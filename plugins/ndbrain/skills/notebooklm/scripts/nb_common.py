#!/usr/bin/env python3
"""Utilidades compartilhadas da skill ndbrain.

Não guarda credenciais: quem guarda o login é a própria CLI `notebooklm`
(pasta ~/.notebooklm). Aqui só fica o estado dos cadernos do vault
(~/.local/share/ndbrain/state.json) e funções de chamada da CLI.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import unicodedata
from pathlib import Path

CONFIG_FILE = Path(
    os.environ.get("NOTEBOOKLM_BRAIN_CONFIG", "~/.config/ndbrain/config.toml")
).expanduser()
STATE_DIR = Path(
    os.environ.get("NOTEBOOKLM_BRAIN_HOME", "~/.local/share/ndbrain")
).expanduser()
STATE_FILE = STATE_DIR / "state.json"
CLI = os.environ.get("NOTEBOOKLM_BIN", "notebooklm")

DEFAULT_VAULT = "~/vault/secondbrain"
DEFAULT_NOTEBOOK = "SecondBrain"
FREE_TIER_SOURCE_LIMIT = 50


def load_config(path: Path | None = None) -> dict:
    """Lê o config.toml da skill (vault, notebook_padrao, max_fontes e a tabela [cadernos])."""
    cfg_path = path or CONFIG_FILE
    if not cfg_path.exists():
        return {}
    text = cfg_path.read_text(encoding="utf-8", errors="replace")
    try:
        import tomllib  # Python 3.11+

        data = tomllib.loads(text)
        return data if isinstance(data, dict) else {}
    except ModuleNotFoundError:
        # Fallback mínimo para Python 3.10: só pares chave = valor simples.
        data: dict = {}
        target = data
        for line in text.splitlines():
            line = line.split("#", 1)[0].strip()
            if line.startswith("[") and line.endswith("]"):
                target = data.setdefault(line.strip("[] \t"), {})
                continue
            if "=" not in line:
                continue
            key, value = (part.strip() for part in line.split("=", 1))
            key = key.strip("\"'")
            try:
                target[key] = json.loads(value)
            except json.JSONDecodeError:
                target[key] = value.strip("\"'")
        return data
    except Exception as exc:  # noqa: BLE001
        print(f"Aviso: config ilegível em {cfg_path}: {exc}", file=sys.stderr)
        return {}


CONFIG = load_config()


def _config_int(key: str, default: int) -> int:
    try:
        return int(CONFIG.get(key, default))
    except (TypeError, ValueError):
        return default


VAULT = Path(
    os.environ.get("SECOND_BRAIN_VAULT") or CONFIG.get("vault") or DEFAULT_VAULT
).expanduser()
DEFAULT_NOTEBOOK = str(CONFIG.get("notebook_padrao") or DEFAULT_NOTEBOOK)
FREE_TIER_SOURCE_LIMIT = _config_int("max_fontes", FREE_TIER_SOURCE_LIMIT)

# Arquivos que NUNCA sobem para a nuvem do Google.
# Padrões fnmatch sobre o caminho relativo ao vault (ex.: "study/cilium/x.md").
NEVER_UPLOAD = (
    "_templates/*",
    "_meta.md",
    "bootstrap.md",
    "_lint/*",
    "_rules/*",
    "log-*.md",
    "journal/*",
    "interviews/*",
    "meetings/*",
    "tasks/*",
    "inbox/*",
    "study/queue/*",
    ".obsidian/*",
    ".git/*",
    ".trash/*",
    ".ai-memory.toml",
    "*.env",
    ".env*",
    "*.pem",
    "*.key",
    "*.kdbx",
    "id_rsa*",
    "*credentials*",
    "secrets.*",
)

# Padrões de NOME de arquivo de segredo: valem em qualquer subpasta (os demais de NEVER_UPLOAD,
# como "log-*.md" e "bootstrap.md", só valem no caminho do vault).
SECRET_NAME_PATTERNS = ("*.env", ".env*", "*.pem", "*.key", "*.kdbx", "id_rsa*", "*credentials*", "secrets.*")

# Marcadores de segredo no conteúdo. Se aparecerem, o arquivo é recusado.
_PEM_KINDS = ("PRIVATE KEY", "OPENSSH PRIVATE KEY", "RSA PRIVATE KEY", "EC PRIVATE KEY", "PGP PRIVATE KEY BLOCK")
# Montados em partes para o próprio código não parecer uma chave real aos scanners de segredo.
SECRET_MARKERS = tuple("-----BEGIN " + k + "-----" for k in _PEM_KINDS) + (
    "ghp_",
    "github_pat_",
    "sk-ant-",
    "sk-proj-",
    "xoxb-",
    "xoxp-",
    "glpat-",
    "Authorization: Bearer ",
    "aws_secret_access_key",
)

# Formatos que precisam de regex (texto solto como "ASIA" não deve disparar).
SECRET_REGEXES = (
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bASIA[0-9A-Z]{16}\b"),
    re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b"),
    re.compile(r"\bnpm_[0-9A-Za-z]{36}\b"),
)


# Modelos do Obsidian que a skill traz (cópia do padrão); o do cofre sempre vale mais.
TEMPLATES_DIR = Path(__file__).resolve().parent.parent / "templates"


def bundled_templates() -> dict[str, Path]:
    """{nome do arquivo: caminho} dos modelos embutidos na skill."""
    if not TEMPLATES_DIR.is_dir():
        return {}
    return {p.name: p for p in sorted(TEMPLATES_DIR.glob("*.md")) if p.is_file() and not p.is_symlink()}


def missing_templates(vault: Path) -> list[str]:
    """Modelos embutidos que ainda não existem em <cofre>/_templates/."""
    folder = vault / "_templates"
    return [name for name in bundled_templates() if not (folder / name).exists() and not (folder / name).is_symlink()]


def install_templates(vault: Path) -> list[str]:
    """Copia para <cofre>/_templates/ só os modelos que faltam. Nunca sobrescreve. Devolve os criados."""
    folder = vault / "_templates"
    if folder.is_symlink():
        raise CliError(f"{folder} é um link simbólico; o cofre não usa links dentro dele.")
    bundled = bundled_templates()
    created: list[str] = []
    for name in missing_templates(vault):
        folder.mkdir(parents=True, exist_ok=True)
        dest = folder / name
        # "x" falha se o arquivo aparecer entre a checagem e a gravação: nunca sobrescreve.
        with dest.open("x", encoding="utf-8") as fh:
            fh.write(bundled[name].read_text(encoding="utf-8"))
        created.append(name)
    return created


def clean_relpath(relpath: str) -> str:
    """Tira só o prefixo "./" (e "/" inicial): ".obsidian/a.md" continua com o ponto.

    `str.lstrip("./")` remove caracteres, não prefixo, e transformava ".obsidian/a.md" em
    "obsidian/a.md", o que escapava do bloqueio de pastas ocultas.
    """
    rel = relpath
    while rel.startswith("./"):
        rel = rel[2:]
    return rel.lstrip("/")


def has_secret(text: str) -> bool:
    """True se o texto contém marcador ou formato conhecido de segredo."""
    return any(m in text for m in SECRET_MARKERS) or any(r.search(text) for r in SECRET_REGEXES)


# Pastas onde a skill nunca grava saída (credenciais).
OUTPUT_BLOCKED_DIRS = (".ssh", ".aws", ".gnupg", ".notebooklm", ".config", ".git", ".obsidian")


class CliError(RuntimeError):
    """Erro vindo da CLI notebooklm ou de saída inesperada."""


def eprint(*args: object) -> None:
    print(*args, file=sys.stderr)


def require_cli() -> None:
    if shutil.which(CLI) is None:
        eprint(f"Erro: comando `{CLI}` não encontrado no PATH.")
        eprint('Instale com: uv tool install "notebooklm-py[browser]"')
        eprint("Depois: notebooklm login")
        sys.exit(2)


def _parse_json(text: str):
    s = text.strip()
    if not s:
        return {}
    try:
        return json.loads(s)
    except json.JSONDecodeError:
        pass
    # Alguns comandos podem emitir linhas de status antes do JSON.
    decoder = json.JSONDecoder()
    starts = [i for i, ch in enumerate(s) if ch in "{["]
    for i in reversed(starts):
        try:
            obj, end = decoder.raw_decode(s[i:])
        except json.JSONDecodeError:
            continue
        if not s[i + end :].strip():
            return obj
    raise ValueError(f"saída não é JSON válido: {s[:200]!r}")


def run_cli(
    args: list[str],
    *,
    input_text: str | None = None,
    check: bool = True,
    timeout: int | None = None,
):
    """Roda `notebooklm ...` e devolve o JSON da saída.

    Com check=False, em erro devolve {"error": True, "returncode": ..., "message": ...}.
    """
    require_cli()
    cmd = [CLI, *args]
    try:
        proc = subprocess.run(
            cmd,
            input=input_text,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired as exc:
        raise CliError(f"tempo esgotado ({timeout}s) rodando `notebooklm {' '.join(args[:2])}`") from exc
    if proc.returncode != 0:
        msg = (proc.stderr or proc.stdout or "").strip()
        if check:
            raise CliError(
                f"`notebooklm {' '.join(args[:2])}` falhou (código {proc.returncode}): {msg}"
            )
        return {"error": True, "returncode": proc.returncode, "message": msg}
    try:
        return _parse_json(proc.stdout or "")
    except ValueError as exc:
        raise CliError(str(exc)) from exc


def cli_version() -> str:
    require_cli()
    proc = subprocess.run([CLI, "--version"], capture_output=True, text=True, timeout=30)
    return (proc.stdout or proc.stderr or "").strip()


def auth_check(profile: str | None = None) -> tuple[bool, object]:
    """Verifica login de verdade (teste de rede incluso)."""
    prefix = ["-p", profile] if profile else []
    payload = run_cli(prefix + ["auth", "check", "--test", "--json"], check=False, timeout=120)
    if not isinstance(payload, dict):
        return False, payload
    if payload.get("error"):
        return False, payload
    checks = payload.get("checks") or {}
    ok = payload.get("status") == "ok"
    if isinstance(checks, dict) and "token_fetch" in checks:
        ok = ok and bool(checks.get("token_fetch"))
    return ok, payload


def auth_help(payload: object | None = None) -> str:
    lines = ["Login ausente, expirado ou inválido."]
    if isinstance(payload, dict):
        msg = payload.get("message") or payload.get("error_message")
        if msg:
            lines.append(f"Detalhe: {msg}")
    lines.append("Rode no terminal com tela:  notebooklm login")
    lines.append("Depois confira:             notebooklm auth check --test --json")
    return "\n".join(lines)


def items(payload: object, *keys: str) -> list:
    """Extrai a lista de um envelope JSON (lista pura ou {chave: [...]})"""
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict):
        for key in keys:
            value = payload.get(key)
            if isinstance(value, list):
                return value
    return []


# Cadernos criados nesta execução: o sync/add avisam que falta uma coleção (nb_colecao.announce_created).
CREATED_THIS_RUN: list[dict] = []


def list_notebooks() -> list[dict]:
    return [row for row in items(run_cli(["list", "--json"]), "notebooks") if isinstance(row, dict)]


def resolve_notebook(title_or_id: str | None, *, allow_create: bool = False, exact: bool = False) -> dict:
    """Acha um caderno por id, título exato ou trecho único do título.

    O valor "-" (ou vazio) usa o notebook_padrao do config.toml.
    Com exact=True só vale id ou título idêntico (sem casar por trecho), para nunca
    mandar notas para um caderno parecido por engano.
    """
    if not title_or_id or title_or_id == "-":
        title_or_id = DEFAULT_NOTEBOOK
    rows = list_notebooks()
    for row in rows:
        if row.get("id") == title_or_id:
            return row
    same_title = [row for row in rows if row.get("title") == title_or_id]
    if len(same_title) == 1:
        return same_title[0]
    needle = title_or_id.casefold()
    partial = [] if exact else [row for row in rows if needle in str(row.get("title", "")).casefold()]
    if len(partial) == 1:
        return partial[0]
    if len(partial) > 1:
        titles = "\n".join(f"  - {row.get('title')} ({row.get('id')})" for row in partial)
        raise CliError(f"Mais de um caderno combina com {title_or_id!r}:\n{titles}")
    if allow_create:
        payload = run_cli(["create", title_or_id, "--json"])
        nb = payload.get("notebook") if isinstance(payload, dict) else None
        if isinstance(nb, dict) and nb.get("id"):
            CREATED_THIS_RUN.append(nb)
            return nb
        raise CliError(f"create não devolveu o id do caderno: {payload!r}")
    if not rows:
        raise CliError(
            f"Caderno {title_or_id!r} não existe e nenhum caderno foi encontrado na conta."
        )
    known = "\n".join(f"  - {row.get('title')} ({row.get('id')})" for row in rows)
    raise CliError(
        f"Caderno {title_or_id!r} não encontrado. Cadernos existentes:\n{known}\n"
        f'Para criar: python3 scripts/nb_sync.py "{title_or_id}" PASTA --create'
    )


def collection_overrides() -> dict[str, str]:
    """Tabela `[colecoes]` do config.toml: pasta do vault -> nome de uma coleção do NotebookLM."""
    raw = CONFIG.get("colecoes")
    if not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for folder, name in raw.items():
        key = str(folder).strip().strip("/").removeprefix("./")
        if key and isinstance(name, str) and name.strip():
            out[key] = name.strip()
    return out


def collection_for_folder(folder: str | None) -> str | None:
    """Coleção mapeada para uma pasta do vault; vale a chave mais específica (prefixo mais longo)."""
    if not folder:
        return None
    path = str(folder).strip().strip("/")
    best = None
    for key, name in collection_overrides().items():
        if path == key or path.startswith(key + "/"):
            if best is None or len(key) > len(best[0]):
                best = (key, name)
    return best[1] if best else None


def list_collections() -> list[dict]:
    return [r for r in items(run_cli(["collection", "list", "--json"]), "collections") if isinstance(r, dict)]


def collection_notebooks(collection_ref: str) -> list[dict]:
    payload = run_cli(["collection", "notebooks", collection_ref, "--json"])
    return [r for r in items(payload, "notebooks") if isinstance(r, dict)]


def add_to_collection(name: str, notebook_ids: list[str], *, create: bool = False) -> str:
    """Põe cadernos numa coleção (um caderno fica em uma só: isto o move). Devolve o nome da coleção.

    Sem `create`, coleção inexistente é erro: quem decide criar uma nova é o usuário.
    """
    def find() -> dict | None:
        return next((c for c in list_collections() if str(c.get("name", "")).casefold() == name.strip().casefold()), None)

    found = find()
    if found is None:
        if not create:
            known = ", ".join(str(c.get("name")) for c in list_collections()) or "(nenhuma)"
            raise CliError(f"A coleção {name!r} não existe. Existentes: {known}. Para criar: use --create (só com o aval do usuário).")
        run_cli(["collection", "create", name.strip(), "--json"], check=False)
        found = find()  # confere na lista: a CLI pode avisar de erro de gravação mesmo tendo criado
        if found is None:
            raise CliError(f"Não consegui confirmar a criação da coleção {name!r}.")
    run_cli(["collection", "add", str(found["id"]), *notebook_ids, "--json"])
    return str(found.get("name"))


def source_rows(notebook_id: str) -> list[dict]:
    payload = run_cli(["source", "list", "-n", notebook_id, "--json"])
    return [row for row in items(payload, "sources") if isinstance(row, dict)]


def _source_id_from_add(payload: object) -> str | None:
    if not isinstance(payload, dict):
        return None
    sources = payload.get("sources")
    if isinstance(sources, list) and sources and isinstance(sources[0], dict):
        return sources[0].get("id")
    source = payload.get("source")
    if isinstance(source, dict) and source.get("id"):
        return source["id"]
    for key in ("source_id", "id"):
        if isinstance(payload.get(key), str):
            return payload[key]
    return None


def wait_source(notebook_id: str, source_id: str, title: str, timeout: int = 600) -> None:
    """Espera a fonte ficar pronta (status ready); levanta CliError se falhar."""
    wait = run_cli(
        ["source", "wait", source_id, "-n", notebook_id, "--timeout", str(timeout), "--json"],
        check=False,
        timeout=timeout + 100,
    )
    if isinstance(wait, dict):
        if wait.get("error"):
            raise CliError(f"fonte {title} não ficou pronta: {wait.get('message', wait)}")
        status = wait.get("status")
        if status and status != "ready":
            raise CliError(f"fonte {title} terminou com status {status!r}: {wait!r}")


def add_source(notebook_id: str, path: Path, title: str) -> str:
    """Sobe um arquivo e espera ficar pronto. Devolve o source_id."""
    payload = run_cli(
        ["source", "add", str(path), "-n", notebook_id, "--title", title, "--json"],
        timeout=600,
    )
    source_id = _source_id_from_add(payload)
    if not source_id:
        raise CliError(f"source add não devolveu id: {payload!r}")
    wait_source(notebook_id, source_id, title)
    return source_id


def delete_source(notebook_id: str, source_id: str) -> bool:
    payload = run_cli(
        ["source", "delete", source_id, "-n", notebook_id, "-y", "--json"],
        check=False,
        timeout=120,
    )
    return not (isinstance(payload, dict) and payload.get("error"))


def load_state() -> dict:
    if STATE_FILE.exists():
        try:
            data = json.loads(STATE_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("notebooks"), dict):
                return data
        except (json.JSONDecodeError, OSError) as exc:
            eprint(f"Aviso: estado local ilegível ({STATE_FILE}): {exc}. Começando vazio.")
    return {"version": 1, "notebooks": {}}


def save_state(state: dict) -> None:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    tmp = STATE_FILE.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, STATE_FILE)
    try:
        os.chmod(STATE_FILE, 0o600)
    except OSError:
        pass


def source_id_to_path(state: dict, notebook_id: str, source_id: str) -> str | None:
    entry = state.get("notebooks", {}).get(notebook_id) or {}
    sources = entry.get("sources") or {}
    for relpath, meta in sources.items():
        if isinstance(meta, dict) and meta.get("source_id") == source_id:
            return relpath
    return None


def external_source_info(state: dict, notebook_id: str, source_id: str) -> dict | None:
    """Metadados de fonte externa (URL/arquivo/Drive/pesquisa) salva por nb_add."""
    entry = state.get("notebooks", {}).get(notebook_id) or {}
    external = entry.get("external") or {}
    meta = external.get(source_id)
    return meta if isinstance(meta, dict) else None


TOPIC_TOPS = {"study": "study", "video": "video", "projeto": "projects"}


# Palavras que não seguem o `.title()` comum: siglas e nomes com caixa própria.
DISPLAY_WORDS = {
    "ai": "AI", "aiops": "AIOps", "api": "API", "cd": "CD", "ci": "CI", "ebpf": "eBPF",
    "finops": "FinOps", "gitops": "GitOps", "graphrag": "GraphRAG", "iac": "IaC", "llm": "LLM",
    "mcp": "MCP", "opa": "OPA", "rag": "RAG", "siem": "SIEM", "soar": "SOAR", "sre": "SRE",
}


def display_name(folder_name: str) -> str:
    """Nome de pasta para título de caderno: "graphrag" -> "GraphRAG", "argo-cd" -> "Argo CD"."""
    words = re.split(r"[-_\s]+", folder_name.strip())
    return " ".join(DISPLAY_WORDS.get(w.lower(), w.title()) for w in words if w)


def _slug(text: str) -> str:
    name = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", name).strip("-")


def notebook_overrides() -> dict[str, str]:
    """Tabela `[cadernos]` do config.toml: pasta do vault -> título exato de um caderno que já existe.

    Serve para manter o nome que o caderno já tem no servidor em vez do nome calculado pela pasta
    ("study/ai/rag" = "Study: IA RAG"). Chave sem barras no fim e sem `./`; valor vazio é ignorado.
    """
    raw = CONFIG.get("cadernos")
    if not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for folder, title in raw.items():
        key = str(folder).strip().strip("/").removeprefix("./")
        if key and isinstance(title, str) and title.strip():
            out[key] = title.strip()
    return out


def mapped_title(folder_key: str, default: str) -> str:
    """Título do caderno para uma pasta: o mapeado no config, ou o calculado (`default`)."""
    return notebook_overrides().get(folder_key.strip("/"), default)


def topic_folder(notebook_title: str | None) -> str | None:
    """Pasta do vault que corresponde a um caderno de assunto.

    "Study: Cilium" -> study/cilium; "Study: AI: GraphRAG" -> study/ai/graphrag;
    "Study: AI: Geral" -> study/ai. A pasta pode não existir ainda: quem grava a cria
    (`mkdir -p`, só dentro do vault). Título que não é de assunto (ex.: "SecondBrain") devolve
    None e a saída cai no inbox/. Caderno listado em `[cadernos]` volta para a pasta mapeada.
    """
    wanted = (notebook_title or "").strip().casefold()
    for folder, title in notebook_overrides().items():
        if title.casefold() == wanted:
            return folder
    m = re.match(r"^\s*(study|video|projeto)\s*:\s*(.+?)\s*$", notebook_title or "", re.IGNORECASE)
    if not m:
        return None
    top = TOPIC_TOPS[m.group(1).lower()]
    slugs = [x for x in (_slug(part) for part in m.group(2).split(":")) if x]
    if not slugs:
        return None
    if slugs[-1] == "geral":
        slugs = slugs[:-1]
    return "/".join([top, *slugs])


def resolve_vault_output(path_text: str, notebook_title: str | None = None) -> Path:
    """Resolve saída relativa: nome solto vai para a pasta do assunto do caderno, ou inbox/.

    Com caderno "Study: Cilium", `relatorio.md` vira study/cilium/relatorio.md; se a pasta
    não existir, quem grava a cria. A saída precisa ficar dentro do vault (já resolvido, sem
    escapar por `..` ou link simbólico) e fora de pastas de credenciais; senão o script
    para com erro.
    """
    p = Path(path_text).expanduser()
    if not p.is_absolute():
        if "/" not in path_text:
            p = Path(topic_folder(notebook_title) or "inbox") / p
        p = VAULT / p
    vault_real = VAULT.resolve()
    real = p.resolve()
    try:
        rel = real.relative_to(vault_real)
    except ValueError:
        eprint(f"Erro: a saída {real} fica fora do vault ({vault_real}). Use um caminho dentro do vault.")
        raise SystemExit(1) from None
    if any(part in OUTPUT_BLOCKED_DIRS for part in rel.parts):
        eprint(f"Erro: não gravo em {rel} (pasta reservada).")
        raise SystemExit(1)
    return real
