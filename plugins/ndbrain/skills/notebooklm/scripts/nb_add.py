#!/usr/bin/env python3
"""nb_add.py — adiciona uma fonte externa a um caderno do NotebookLM.

Aceita:
  - URL de YouTube                (source add URL)  -> ex.: nb.py add - "https://youtu.be/..."
  - URL de site                   (source add URL)  -> ex.: nb.py add - https://...
  - arquivo local (PDF, DOCX, MD, TXT, CSV, imagem, áudio, vídeo...)
  - Google Drive (documento nativo ou arquivo por id/URL)
  - assunto/pesquisa na web       (padrão quando não é URL nem arquivo existente:
                                   pesquisa profunda e importa só as fontes citadas)
  - texto colado                  (--type text)

Uso simples (o tipo é detectado sozinho):
  nb.py add - "https://www.youtube.com/watch?v=..."
  nb.py add - https://docs.cilium.io/en/stable/overview/intro/ --title "Cilium docs"
  nb.py add - ~/Downloads/artigo.pdf
  nb.py add - ~/Downloads/artigo.pdf --dry-run
  nb.py add - "eBPF no Kubernetes"          # pesquisa na web (deep, cited-only)
  nb.py add - "texto para colar" --type text --title "Anotações"
  nb.py add "SecondBrain: Cilium" https://... --create

Opções avançadas (raramente precisam ser digitadas):
  --mode fast          pesquisa rápida (padrão: deep)
  --all-sources        importar todas as fontes encontradas (padrão: só as citadas)
  --type file|url|youtube|drive|drive-file|research|text  força um tipo

Regras:
- O arquivo é resolvido antes de subir (o vault é um link simbólico, e a CLI
  recusa caminhos com link simbólico sem --follow-symlinks).
- Arquivos/vault na lista NEVER_UPLOAD e arquivos com cara de segredo são recusados.
- Respeita o limite de fontes do plano grátis (padrão 50), a menos que --force.
- Registra a fonte em state.json (chave `external`) só para mostrar a origem nas
  citações de `search`/`ask`; não interfere no sync do vault.
"""

from __future__ import annotations

import argparse
import datetime as dt
import fnmatch
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_colecao  # noqa: E402
import nb_common as nb  # noqa: E402

URL_RE = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*://")
YOUTUBE_HOSTS = ("youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "youtube-nocookie.com")
DRIVE_ID_RE = re.compile(r"/d/([A-Za-z0-9_-]{10,})")
DRIVE_QUERY_RE = re.compile(r"[?&]id=([A-Za-z0-9_-]{10,})")
KINDS = ("auto", "url", "youtube", "file", "text", "drive", "drive-file", "research")
MIME_TYPES = ("google-doc", "google-slides", "google-sheets", "pdf")
EXTERNAL_BLOCKED_DIRS = (".ssh", ".aws", ".gnupg")
FILE_EXTENSIONS = (
    ".pdf", ".txt", ".md", ".markdown", ".doc", ".docx", ".pptx", ".rtf",
    ".odt", ".csv", ".tsv", ".epub", ".html", ".htm", ".png", ".jpg",
    ".jpeg", ".webp", ".mp3", ".wav", ".m4a", ".mp4", ".mov",
)


def is_url(value: str) -> bool:
    return bool(URL_RE.match(value))


def is_youtube(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host in YOUTUBE_HOSTS or host.endswith(".youtube.com")


def default_drive_mime(source: str) -> str:
    if not is_url(source):
        return "google-doc"
    path = urlparse(source).path.lower()
    if "/presentation" in path:
        return "google-slides"
    if "/spreadsheets" in path:
        return "google-sheets"
    return "google-doc"


def drive_id_from(source: str) -> str:
    if not is_url(source):
        return source.strip()
    match = DRIVE_ID_RE.search(source) or DRIVE_QUERY_RE.search(source)
    return match.group(1) if match else source


def _pattern_blocked(relpath: str, name: str) -> bool:
    for pat in nb.NEVER_UPLOAD:
        if fnmatch.fnmatch(relpath, pat) or fnmatch.fnmatch(name, pat):
            return True
        if not pat.endswith("/") and fnmatch.fnmatch(relpath, pat + "/*"):
            return True
    return False


def check_local_file(source: str) -> Path:
    """Valida o arquivo local e devolve o caminho já resolvido (sem symlinks)."""
    raw = Path(source).expanduser()
    if not raw.exists():
        raise nb.CliError(
            f"Arquivo não encontrado: {source}. "
            "Para colar texto use --type text; para pesquisar na web use --type research."
        )
    real = raw.resolve()
    if not real.is_file():
        raise nb.CliError(f"Não é um arquivo: {source}")
    if any(part in EXTERNAL_BLOCKED_DIRS for part in real.parts):
        raise nb.CliError(f"Arquivo bloqueado por privacidade (pasta de segredos): {real}")
    vault = nb.VAULT.expanduser().resolve()
    try:
        rel = real.relative_to(vault).as_posix()
    except ValueError:
        rel = None
    if rel is not None:
        rel_clean = nb.clean_relpath(rel)
        if any(part.startswith(".") for part in rel_clean.split("/")):
            raise nb.CliError(f"Arquivo bloqueado por privacidade (pasta oculta do vault): {rel}")
        if _pattern_blocked(rel_clean, real.name):
            raise nb.CliError(f"Arquivo bloqueado pela lista NEVER_UPLOAD do vault: {rel}")
    elif _pattern_blocked(real.name, real.name):
        raise nb.CliError(f"Arquivo bloqueado por privacidade (nome perigoso): {real.name}")
    try:
        with real.open("rb") as fh:
            head = fh.read(2_000_000)
    except OSError as exc:
        raise nb.CliError(f"Não consegui ler o arquivo {real}: {exc}") from exc
    if nb.has_secret(head.decode('utf-8', errors='replace')):
        raise nb.CliError(f"Arquivo parece conter segredo/chave e NÃO foi enviado: {real}")
    return real


def resolve_kind(source: str, requested: str) -> str:
    if requested != "auto":
        if requested in ("url", "youtube") and not is_url(source):
            raise nb.CliError(f"Para --type {requested}, informe uma URL http(s)://...")
        if requested == "file":
            check_local_file(source)
        if requested == "youtube" and not is_youtube(source):
            raise nb.CliError(f"A URL não parece do YouTube: {source}")
        return requested
    if is_url(source):
        host = (urlparse(source).hostname or "").lower()
        if is_youtube(source):
            return "youtube"
        if host == "docs.google.com":
            return "drive"
        if host == "drive.google.com":
            return "drive-file"
        return "url"
    if Path(source).expanduser().exists():
        return "file"
    # Parece um caminho de arquivo digitado errado: não faz pesquisa com isso.
    low = source.lower()
    looks_like_path = (
        "/" in source
        or source.startswith("~")
        or any(low.endswith(ext) for ext in FILE_EXTENSIONS)
    )
    if looks_like_path:
        raise nb.CliError(
            f"Arquivo não encontrado: {source}. "
            "Confira o caminho; se for um assunto de pesquisa, escreva sem barra e sem extensão."
        )
    # Texto livre (assunto): pesquisa na web no NotebookLM.
    return "research"


def payload_title(payload: object) -> str | None:
    if not isinstance(payload, dict):
        return None
    sources = payload.get("sources")
    if isinstance(sources, list) and sources and isinstance(sources[0], dict):
        if sources[0].get("title"):
            return str(sources[0]["title"])
    source = payload.get("source")
    if isinstance(source, dict) and source.get("title"):
        return str(source["title"])
    if isinstance(payload.get("title"), str):
        return payload["title"]
    return None


def payload_source_id(payload: object) -> str | None:
    sid = nb._source_id_from_add(payload)  # noqa: SLF001 - helper interno do mesmo pacote
    if sid:
        return sid
    if isinstance(payload, dict):
        for key in ("id", "source_id"):
            if isinstance(payload.get(key), str):
                return payload[key]
        source = payload.get("source")
        if isinstance(source, dict) and isinstance(source.get("id"), str):
            return source["id"]
    return None


def save_external(state: dict, notebook_id: str, notebook_title: str, source_id: str,
                  kind: str, origin: str, title: str) -> None:
    entry = state["notebooks"].setdefault(
        notebook_id, {"title": notebook_title, "sources": {}}
    )
    entry.setdefault("sources", {})
    external = entry.setdefault("external", {})
    external[source_id] = {
        "kind": kind,
        "origin": origin,
        "title": title,
        "added": dt.date.today().isoformat(),
    }
    nb.save_state(state)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="nb.py add",
        description="Adiciona uma fonte externa (URL/YouTube, arquivo, Drive, texto ou pesquisa) a um caderno.",
    )
    parser.add_argument("notebook", help='Título ou id do caderno; "-" usa o notebook_padrao do config')
    parser.add_argument(
        "source",
        help=("URL (web/YouTube), caminho de arquivo, id/URL do Drive, texto ou consulta. "
              "Use - para ler texto da entrada padrão"),
    )
    parser.add_argument("--type", choices=KINDS, default="auto",
                        help="Tipo da fonte (padrão: detecta URL/YouTube/Drive/arquivo)")
    parser.add_argument("--title", help="Título da fonte no caderno")
    parser.add_argument("--mime-type", choices=MIME_TYPES,
                        help="Tipo do documento Google Drive (só para --type drive; padrão detecta ou google-doc)")
    parser.add_argument("--mode", choices=("fast", "deep"), default=None,
                        help="Profundidade da pesquisa (padrão: deep; com --from drive usa fast automaticamente)")
    parser.add_argument("--from", dest="from_source", choices=("web", "drive"), default="web",
                        help="Onde pesquisar (--type research)")
    parser.add_argument("--cited-only", action="store_true",
                        help="Importar só as fontes citadas no relatório (já é o padrão da pesquisa)")
    parser.add_argument("--all-sources", action="store_true",
                        help="Pesquisa: importar todas as fontes encontradas, não só as citadas")
    parser.add_argument("--timeout", type=int, default=None,
                        help="Segundos de espera (padrão 600; research 1800)")
    parser.add_argument("--create", action="store_true", help="Cria o caderno se não existir")
    parser.add_argument("--dry-run", "-n", action="store_true", help="Só mostra o plano, sem enviar nada")
    parser.add_argument("--force", action="store_true", help="Permite passar do limite de fontes")
    parser.add_argument("--max-sources", type=int, default=nb.FREE_TIER_SOURCE_LIMIT)
    args = parser.parse_args(argv)

    source = args.source
    stdin_text: str | None = None
    if source == "-":
        stdin_text = sys.stdin.read()
        if not stdin_text.strip():
            nb.eprint("Entrada padrão vazia.")
            return 2
        source = stdin_text.strip()
        kind = args.type if args.type != "auto" else "text"
        if kind != "text":
            nb.eprint("Com `-` (entrada padrão) use --type text ou deixe o tipo automático.")
            return 2
    else:
        kind = resolve_kind(source, args.type)

    mode = args.mode
    cited_only = not args.all_sources
    if kind == "research":
        if mode is None:
            mode = "fast" if args.from_source == "drive" else "deep"
        if mode == "deep" and args.from_source == "drive":
            nb.eprint("Pesquisa --mode deep só funciona com --from web (o Drive aceita --mode fast).")
            return 2

    real_file: Path | None = None
    if kind == "file":
        real_file = check_local_file(source)
    if kind == "text":
        text_to_check = stdin_text if stdin_text is not None else source
        if nb.has_secret(text_to_check):
            nb.eprint("O texto parece conter segredo/chave e NÃO foi enviado.")
            return 1

    origin = source
    if kind == "file" and real_file is not None:
        origin = str(real_file)
    elif kind == "text":
        origin = "texto colado"
    elif kind in ("drive", "drive-file"):
        origin = source

    nb.require_cli()
    ok, payload = nb.auth_check()
    if not ok:
        nb.eprint(nb.auth_help(payload))
        return 2

    notebook_title = nb.DEFAULT_NOTEBOOK if args.notebook in ("-", "", None) else args.notebook
    try:
        notebook = nb.resolve_notebook(args.notebook)
    except nb.CliError:
        if not args.create:
            raise
        if args.dry_run:
            print(f"[dry-run] criaria o caderno {notebook_title!r}")
            notebook = None
        else:
            notebook = nb.resolve_notebook(args.notebook, allow_create=True)
            nb_colecao.announce_created()

    nb_id: str | None = None
    nb_title = notebook_title
    current = 0
    if notebook is not None:
        nb_id = notebook["id"]
        nb_title = str(notebook.get("title") or notebook_title)
        current = len(nb.source_rows(nb_id))
        if current >= args.max_sources and not args.force:
            nb.eprint(
                f"Erro: o caderno {nb_title!r} já tem {current} fonte(s), no limite de "
                f"{args.max_sources} do plano grátis. Use outro caderno (--create) ou --force se o plano for maior."
            )
            return 3
        if kind == "research" and args.max_sources - current < 10 and not args.force:
            nb.eprint(
                f"Aviso: restam só {args.max_sources - current} vaga(s) de fonte no caderno; "
                "a pesquisa pode importar várias. Considere --cited-only."
            )

    labels = {
        "url": "URL",
        "youtube": "YouTube",
        "file": "arquivo",
        "text": "texto",
        "drive": "Google Drive",
        "drive-file": "arquivo do Drive",
        "research": "pesquisa",
    }
    if args.dry_run:
        print(f"[dry-run] adicionaria {labels[kind]}: {origin}")
        if real_file is not None:
            print(f"  arquivo resolvido: {real_file}")
        if kind == "drive":
            print(f"  Drive: id={drive_id_from(source)} mime={args.mime_type or default_drive_mime(source)}")
        if kind == "research":
            print(f"  pesquisa: modo={mode} fonte={args.from_source} cited-only={cited_only}")
        if nb_id is not None:
            print(f"  caderno: {nb_title} ({nb_id}) — {current} fonte(s) atual(is)")
        else:
            print(f"  caderno novo: {notebook_title!r}")
        print("dry-run: nada foi enviado.")
        return 0

    if nb_id is None:
        nb.eprint("Erro: caderno não informado.")
        return 1

    state = nb.load_state()

    if kind == "research":
        wait_timeout = args.timeout or 1800
        before_rows = nb.source_rows(nb_id)
        before_ids = {row.get("id") for row in before_rows}
        cmd = [
            "source", "add-research", source, "-n", nb_id,
            "--mode", mode, "--from", args.from_source,
            "--import-all", "--timeout", str(wait_timeout), "--json",
        ]
        if cited_only or args.cited_only:
            cmd.append("--cited-only")
        print(f"Pesquisando ({mode}, {args.from_source}) e importando para {nb_title}...")
        try:
            result = nb.run_cli(cmd, timeout=wait_timeout + 600)
        except Exception as exc:  # noqa: BLE001
            nb.eprint(f"FALHA na pesquisa: {exc}")
            return 1
        after_rows = nb.source_rows(nb_id)
        added_rows = [row for row in after_rows if row.get("id") not in before_ids]
        for row in added_rows:
            sid = row.get("id")
            if not sid:
                continue
            title = str(row.get("title") or sid)
            save_external(state, nb_id, nb_title, sid, "research", source, title)
        if added_rows:
            print(f"Fontes importadas: {len(added_rows)}")
            for row in added_rows:
                print(f"  + {row.get('title') or row.get('id')}")
        else:
            message = result.get("message") if isinstance(result, dict) else None
            print("Pesquisa concluída; nenhuma fonte nova apareceu no caderno.")
            if message:
                print(f"  {message}")
        return 0

    wait_timeout = args.timeout or 600
    run_kwargs: dict = {"timeout": 600}
    if kind in ("url", "youtube"):
        cmd = ["source", "add", source, "-n", nb_id]
        if args.title:
            cmd += ["--title", args.title]
        cmd += ["--json"]
    elif kind == "file":
        if real_file is None:
            raise nb.CliError("Arquivo local não resolvido.")
        title = args.title or real_file.name
        cmd = [
            "source", "add", str(real_file), "-n", nb_id,
            "--type", "file", "--title", title, "--json",
        ]
    elif kind == "text":
        cmd = ["source", "add", "-", "-n", nb_id, "--type", "text"]
        if args.title:
            cmd += ["--title", args.title]
        cmd += ["--json"]
        run_kwargs["input_text"] = stdin_text if stdin_text is not None else source
    elif kind == "drive":
        file_id = drive_id_from(source)
        title = args.title or "Google Drive"
        mime = args.mime_type or default_drive_mime(source)
        cmd = [
            "source", "add-drive", file_id, title, "-n", nb_id,
            "--mime-type", mime, "--json",
        ]
    elif kind == "drive-file":
        cmd = ["source", "add-drive-file", source, "-n", nb_id]
        if args.title:
            cmd += ["--title", args.title]
        cmd += ["--json"]
    else:  # pragma: no cover - choices já cobrem todos os tipos
        nb.eprint(f"Tipo não suportado: {kind}")
        return 2

    try:
        result = nb.run_cli(cmd, **run_kwargs)
        sid = payload_source_id(result)
        if not sid:
            nb.eprint(f"A CLI respondeu sem id de fonte: {result!r}")
            return 1
        title = (
            args.title
            or payload_title(result)
            or (real_file.name if real_file is not None else None)
            or (source if kind in ("url", "youtube") else "fonte externa")
        )
        nb.wait_source(nb_id, sid, str(title), timeout=wait_timeout)
    except Exception as exc:  # noqa: BLE001
        nb.eprint(f"FALHA ao adicionar fonte: {exc}")
        return 1

    save_external(state, nb_id, nb_title, sid, kind, origin, str(title))
    print(f"Fonte adicionada: {title} ({sid})")
    print(f"  caderno: {nb_title} ({nb_id})")
    print("  próxima: python3 scripts/nb.py ask - \"pergunta sobre a fonte\"")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except nb.CliError as exc:
        nb.eprint(f"Erro: {exc}")
        raise SystemExit(1) from exc
