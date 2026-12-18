#!/usr/bin/env python3
"""nb_sync.py — espelha notas do vault Obsidian (~/vault/secondbrain) num caderno do NotebookLM.

Uso:
  nb_sync.py "SecondBrain" study --create --dry-run
  nb_sync.py "SecondBrain" study --create
  nb_sync.py "SecondBrain" study/cilium study/networking
  nb_sync.py "SecondBrain" study --prune --yes
  nb_sync.py --por-assunto --create --dry-run        # um caderno por assunto (study e video)
  nb_sync.py --por-assunto projects --create         # inclui projects só quando você pedir

Regras:
- Só .md; pastas ocultas e as da lista NEVER_UPLOAD (nb_common) ficam de fora.
- Arquivo com cara de segredo (chave privada, token conhecido) é recusado.
- Só reenvia o que mudou (sha256 guardado em ~/.local/share/ndbrain/state.json).
- Na atualização, sobe a versão nova, espera ficar pronta e só então apaga a antiga.
- Dry-run (-n) mostra o plano sem tocar no NotebookLM.
- Acima de 50 fontes (limite do plano grátis) recusa, a menos que --force.
"""

from __future__ import annotations

import argparse
import fnmatch
import hashlib
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_colecao  # noqa: E402
import nb_common as nb  # noqa: E402


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def is_blocked(relpath: str, extra_excludes: list[str]) -> bool:
    rel = nb.clean_relpath(relpath)
    name = rel.rsplit("/", 1)[-1]
    if any(part.startswith(".") for part in rel.split("/")):
        return True
    for pat in (*nb.NEVER_UPLOAD, *extra_excludes):
        if fnmatch.fnmatch(rel, pat):
            return True
        if not pat.endswith("/") and fnmatch.fnmatch(rel, pat + "/*"):
            return True
    # Nome de arquivo de segredo vale em qualquer subpasta ("study/x/secrets.md", "a/id_rsa").
    return any(fnmatch.fnmatch(name, pat) for pat in nb.SECRET_NAME_PATTERNS)


def has_secret_marker(path: Path) -> bool:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return True
    return nb.has_secret(text)


def collect_files(vault: Path, folders: list[str], extra_excludes: list[str]) -> dict[str, Path]:
    root = vault.resolve()
    if not root.is_dir():
        raise SystemExit(f"vault não encontrado: {vault} (ajuste SECOND_BRAIN_VAULT)")
    files: dict[str, Path] = {}
    for folder in folders:
        p = Path(folder).expanduser()
        if not p.is_absolute():
            p = root / p
        p = p.resolve()
        if p != root and root not in p.parents:
            raise SystemExit(f"Caminho fora do vault: {folder}")
        if not p.exists():
            raise SystemExit(f"Pasta ou arquivo não existe: {folder}")
        candidates = [p] if p.is_file() else sorted(p.rglob("*.md"))
        for f in candidates:
            if f.suffix.lower() != ".md":
                continue
            if f.is_symlink():
                nb.eprint(f"  pulando link simbólico: {f}")
                continue
            try:
                rel = f.resolve().relative_to(root).as_posix()
            except ValueError:
                continue
            if is_blocked(rel, extra_excludes):
                continue
            files[rel] = f
    return files


def main(argv: list[str] | None = None) -> int:
    raw_args = argv if argv is not None else sys.argv[1:]
    if "--por-assunto" in raw_args:
        return run_por_assunto(raw_args)

    parser = argparse.ArgumentParser(
        prog="nb.py sync", description="Envia notas do vault para um caderno do NotebookLM."
    )
    parser.add_argument("notebook", help='Título ou id do caderno; "-" usa o notebook_padrao do config')
    parser.add_argument("folders", nargs="+", help="Pastas (ou arquivos) do vault: ex.: study study/cilium")
    parser.add_argument("--create", action="store_true", help="Cria o caderno se não existir")
    parser.add_argument("--dry-run", "-n", action="store_true", help="Só mostra o plano")
    parser.add_argument("--exclude", action="append", default=[], help="Padrão extra a excluir (repetível)")
    parser.add_argument("--prune", action="store_true", help="Remove do caderno o que sumiu do vault")
    parser.add_argument("--yes", "-y", action="store_true", help="Confirma a remoção do --prune")
    parser.add_argument("--force", action="store_true", help="Permite passar do limite de fontes")
    parser.add_argument("--max-sources", type=int, default=nb.FREE_TIER_SOURCE_LIMIT)
    parser.add_argument("--exact", action="store_true", help="Só aceita id ou título idêntico do caderno")
    args = parser.parse_args(argv)

    nb.require_cli()
    ok, payload = nb.auth_check()
    if not ok:
        nb.eprint(nb.auth_help(payload))
        return 2

    files = collect_files(nb.VAULT, args.folders, args.exclude)
    if not files:
        print("Nenhuma nota .md elegível nas pastas informadas.")
        return 0

    # Arquivos com cara de segredo: fora, com aviso alto.
    blocked_secret = []
    for rel in list(files):
        if has_secret_marker(files[rel]):
            blocked_secret.append(rel)
            del files[rel]
    for rel in blocked_secret:
        nb.eprint(f"AVISO: {rel} parece conter segredo/chave e NÃO foi enviado.")

    state = nb.load_state()
    notebook_title = nb.DEFAULT_NOTEBOOK if args.notebook in ("-", "", None) else args.notebook
    try:
        notebook = nb.resolve_notebook(args.notebook, allow_create=False, exact=args.exact)
    except nb.CliError:
        if not args.create:
            raise
        if args.dry_run:
            print(f"[dry-run] criaria o caderno {notebook_title!r}")
            notebook = None
        else:
            notebook = nb.resolve_notebook(args.notebook, allow_create=True, exact=args.exact)
            nb_colecao.announce_created(args.folders)

    if notebook is not None:
        nb_id = notebook["id"]
        nb_title = notebook.get("title") or args.notebook
        entry = state["notebooks"].setdefault(nb_id, {"title": nb_title, "sources": {}})
        sources: dict = entry.setdefault("sources", {})
        remote_rows = nb.source_rows(nb_id)
        remote_ids = {row.get("id") for row in remote_rows if row.get("id")}

        # Estado local só vale se a fonte ainda existe no caderno.
        stale_state = [rel for rel, meta in sources.items() if meta.get("source_id") not in remote_ids]
        for rel in stale_state:
            sources.pop(rel, None)

        unchanged, new, changed = [], [], []
        for rel, path in files.items():
            digest = sha256_file(path)
            meta = sources.get(rel)
            if meta and meta.get("sha256") == digest and meta.get("source_id") in remote_ids:
                unchanged.append(rel)
            elif meta and meta.get("source_id") in remote_ids:
                changed.append((rel, path, digest, meta["source_id"]))
            else:
                new.append((rel, path, digest))

        prunable = [rel for rel in sources if rel not in files]
        pruning = prunable if (args.prune and args.yes) else []
        projected = len(remote_ids) - len(pruning) + len(new) + len(changed)

        print(f"Caderno: {nb_title} ({nb_id})")
        print(f"Notas elegíveis: {len(files)} | iguais: {len(unchanged)} | "
              f"novas: {len(new)} | alteradas: {len(changed)}")
        if prunable and not pruning:
            print(f"Fora do vault (use --prune --yes para remover do caderno): {len(prunable)}")
        if pruning:
            print(f"Serão removidas do caderno: {len(pruning)}")
        if projected > args.max_sources and not args.force:
            nb.eprint(
                f"Erro: o caderno ficaria com {projected} fontes, acima de {args.max_sources} "
                f"(limite do plano grátis). Divida por pasta em cadernos separados "
                f'(ex.: "SecondBrain: Cilium") ou use --force se o plano for maior.'
            )
            return 3

        if args.dry_run:
            for rel, _, _ in new:
                print(f"  + {rel}")
            for rel, _, _, _ in changed:
                print(f"  ~ {rel}")
            for rel in prunable:
                print(f"  - {rel}" + ("" if pruning else "  (ignorado)"))
            print("dry-run: nada foi alterado.")
            return 0
    else:
        # dry-run de caderno novo: lista o que seria enviado
        if len(files) > args.max_sources and not args.force:
            nb.eprint(
                f"Erro: o caderno ficaria com {len(files)} fontes, acima de {args.max_sources} "
                f"(limite do plano grátis). Divida por pasta em cadernos separados "
                f'(ex.: "SecondBrain: Cilium") ou use --force se o plano for maior.'
            )
            return 3
        for rel in sorted(files):
            print(f"  + {rel}")
        print(f"dry-run: criaria o caderno {notebook_title!r} com {len(files)} fontes.")
        return 0

    failures: list[str] = []

    def upload(rel: str, path: Path, digest: str, old_id: str | None = None) -> None:
        try:
            new_id = nb.add_source(nb_id, path, rel)
        except Exception as exc:  # noqa: BLE001 - reporta e segue para as outras notas
            failures.append(f"{rel}: {exc}")
            nb.eprint(f"FALHA ao enviar {rel}: {exc}")
            return
        if old_id and old_id != new_id:
            if not nb.delete_source(nb_id, old_id):
                nb.eprint(f"Aviso: fonte antiga {old_id} de {rel} não foi apagada (nova {new_id} já está lá).")
        sources[rel] = {"source_id": new_id, "sha256": digest, "title": rel}
        nb.save_state(state)
        print(f"  ok  {rel}")

    for rel, path, digest in new:
        upload(rel, path, digest)
    for rel, path, digest, old_id in changed:
        upload(rel, path, digest, old_id=old_id)
    for rel in pruning:
        sid = sources[rel]["source_id"]
        if nb.delete_source(nb_id, sid):
            sources.pop(rel, None)
            nb.save_state(state)
            print(f"  removida  {rel}")
        else:
            failures.append(f"{rel}: não deu para remover do caderno")

    print(
        f"Resumo: enviadas {len(new) + len(changed) - len(failures)} | "
        f"iguais {len(unchanged)} | removidas {len(pruning)} | falhas {len(failures)}"
    )
    return 1 if failures else 0

# ---- modo --por-assunto: um caderno por assunto ------------------------------------------

# Prefixo do caderno por pasta de topo. `projects` só entra quando pedida (pode ter conteúdo sensível).
TOPIC_PREFIX = {"study": "Study", "video": "Video", "projects": "Projeto"}
DEFAULT_TOPS = ("study", "video")
# Subpastas de estrutura, não de assunto: não viram caderno.
STRUCTURAL_DIRS = {"queue", "sources", "articles"}


def topic_title(top: str, sub: str | None, leaf: str | None = None) -> str:
    """Nome do caderno: 'Study: Cilium'; área com assuntos: 'Study: AI: GraphRAG'.

    Notas soltas na pasta de topo vão para 'Study: Geral'; soltas numa área, para 'Study: AI: Geral'.
    """
    prefix = TOPIC_PREFIX.get(top, top.capitalize())
    parts = ["Geral"] if sub is None else [nb.display_name(sub)]
    if leaf is not None:
        parts = [nb.display_name(sub or ""), nb.display_name(leaf)]
    return f"{prefix}: {': '.join(parts)}"


def _subdirs(folder: Path) -> list[Path]:
    return sorted(
        d for d in folder.iterdir()
        if d.is_dir() and not d.is_symlink() and not d.name.startswith(".") and d.name not in STRUCTURAL_DIRS
    )


def group_by_topic(vault: Path, tops: list[str], extra_excludes: list[str]) -> list[tuple[str, list[str], int]]:
    """Devolve [(título do caderno, pastas/arquivos do vault, nº de notas elegíveis)].

    Uma subpasta só com notas é um assunto (um caderno). Uma subpasta que tem outras pastas com
    notas é uma área: cada pasta filha vira um caderno ('Study: AI: GraphRAG') e as notas soltas
    na área vão para 'Study: AI: Geral'.

    O nome calculado pode ser trocado pela tabela `[cadernos]` do config (pasta -> título exato de um
    caderno que já existe); as notas soltas de uma pasta usam a chave da própria pasta.
    """
    root = vault.resolve()
    groups: list[tuple[str, list[str], int]] = []

    def loose_of(folder: Path) -> list[str]:
        rels = sorted(f.relative_to(root).as_posix() for f in folder.glob("*.md") if not f.is_symlink())
        return [r for r in rels if not is_blocked(r, extra_excludes)]

    for top in tops:
        top_dir = root / top
        if not top_dir.is_dir():
            nb.eprint(f"  pasta {top}/ não existe; pulando")
            continue
        loose = loose_of(top_dir)
        if loose:
            groups.append((nb.mapped_title(top, topic_title(top, None)), loose, len(loose)))
        for sub in _subdirs(top_dir):
            children = [
                (child, len(collect_files(root, [f"{top}/{sub.name}/{child.name}"], extra_excludes)))
                for child in _subdirs(sub)
            ]
            children = [(c, n) for c, n in children if n]
            if not children:
                folder = f"{top}/{sub.name}"
                count = len(collect_files(root, [folder], extra_excludes))
                if count:
                    groups.append((nb.mapped_title(folder, topic_title(top, sub.name)), [folder], count))
                continue
            area_loose = loose_of(sub)
            if area_loose:
                groups.append((nb.mapped_title(f"{top}/{sub.name}", topic_title(top, sub.name, "geral")), area_loose, len(area_loose)))
            for child, n in children:
                child_dir = f"{top}/{sub.name}/{child.name}"
                groups.append((nb.mapped_title(child_dir, topic_title(top, sub.name, child.name)), [child_dir], n))
    return groups


def run_por_assunto(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="nb.py sync --por-assunto",
        description="Um caderno por assunto: cada subpasta de study/ e video/ vira o seu caderno.",
    )
    parser.add_argument("--por-assunto", action="store_true", required=True)
    parser.add_argument("tops", nargs="*", default=list(DEFAULT_TOPS),
                        help="Pastas de topo (padrão: study video; projects só se você listar)")
    parser.add_argument("--create", action="store_true", help="Cria os cadernos que faltarem")
    parser.add_argument("--dry-run", "-n", action="store_true", help="Só mostra o plano")
    parser.add_argument("--exclude", action="append", default=[], help="Padrão extra a excluir (repetível)")
    parser.add_argument("--prune", action="store_true", help="Remove do caderno o que sumiu do vault")
    parser.add_argument("--yes", "-y", action="store_true", help="Confirma a remoção do --prune")
    parser.add_argument("--force", action="store_true", help="Permite passar do limite de fontes")
    parser.add_argument("--max-sources", type=int, default=nb.FREE_TIER_SOURCE_LIMIT)
    args = parser.parse_args(argv)

    groups = group_by_topic(nb.VAULT, args.tops, args.exclude)
    if not groups:
        print("Nenhum assunto com notas elegíveis nas pastas informadas.")
        return 0
    print(f"{len(groups)} caderno(s) por assunto:")
    for title, _, count in groups:
        print(f"  - {title}  ({count} nota(s))")

    worst = 0
    for title, folders, _ in groups:
        print(f"\n== {title} ==")
        sub_argv = [title, *folders, "--exact", "--max-sources", str(args.max_sources)]
        for flag, on in (("--create", args.create), ("--dry-run", args.dry_run), ("--prune", args.prune),
                         ("--yes", args.yes), ("--force", args.force)):
            if on:
                sub_argv.append(flag)
        for pat in args.exclude:
            sub_argv += ["--exclude", pat]
        try:
            worst = max(worst, main(sub_argv))
        except nb.CliError as exc:
            nb.eprint(f"Erro em {title}: {exc}")
            worst = max(worst, 1)
    return worst


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except nb.CliError as exc:
        nb.eprint(f"Erro: {exc}")
        raise SystemExit(1) from exc
