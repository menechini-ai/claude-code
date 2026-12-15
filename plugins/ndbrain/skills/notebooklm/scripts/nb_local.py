#!/usr/bin/env python3
"""nb_local.py — busca local no vault Obsidian antes de chamar o NotebookLM.

Funções usadas por `nb_ask.py` (e pela skill) para:
- procurar notas e pastas do vault relacionadas a uma pergunta;
- escolher uma pasta de assunto já existente (sem recriar);
- quando não existe, definir uma pasta nova em `study/<assunto>/`.
"""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path

import nb_common as nb

STOPWORDS = {
    # português: pedidos e palavras comuns
    "a", "o", "as", "os", "um", "uma", "uns", "umas", "de", "do", "da", "dos", "das",
    "em", "no", "na", "nos", "nas", "por", "pelo", "pela", "pelos", "pelas", "para",
    "com", "sem", "sobre", "entre", "ate", "e", "ou", "que", "qual", "quais", "quando",
    "onde", "como", "porque", "se", "ja", "nao", "sim", "mas", "tambem", "muito",
    "mais", "menos", "voce", "vc", "eu", "me", "mim", "te", "seu", "sua", "meu",
    "minha", "meus", "minhas", "este", "esta", "isso", "isto", "aquilo", "aqui",
    "ali", "entao", "pode", "poderia", "tem", "tenho", "tinha", "ter", "sou", "fui",
    "vi", "visto", "fala", "fale", "falar", "diz", "diga", "dizer", "mostra",
    "mostre", "mostrar", "explica", "explique", "explicar", "resume", "resuma",
    "resumir", "resumo", "conta", "conte", "traz", "traga", "trazer", "cria", "crie",
    "criar", "pesquisa", "pesquisar", "busca", "buscar", "procura", "procurar",
    "saber", "quero", "queria", "preciso", "estuda", "estudei", "estudar", "estudo",
    "estudos", "aprendi", "aprender", "notebooklm", "notebook", "caderno", "vault",
    "obsidian", "nota", "notas", "favor", "ola", "oi", "tudo", "bem", "funciona",
    "funcionam", "funcionar", "relaciona", "relacionam", "relacionar", # inglês básico de pedido
    "the", "an", "of", "in", "on", "for", "to", "and", "or", "is", "are", "was",
    "what", "how", "why", "tell", "about", "please", "show", "explain",
    "summarize", "summary", "search", "find",
}


def strip_accents(text: str) -> str:
    return "".join(
        ch for ch in unicodedata.normalize("NFKD", text) if not unicodedata.combining(ch)
    )


def slugify(text: str) -> str:
    s = strip_accents(text).lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s or "nota"


def keywords(question: str) -> list[str]:
    """Extrai palavras-chave úteis da pergunta (sem stopwords)."""
    words = re.findall(r"[0-9A-Za-zÀ-ÖØ-öø-ÿ][0-9A-Za-zÀ-ÖØ-öø-ÿ_-]*", question)
    result: list[str] = []
    seen: set[str] = set()
    for word in words:
        low = strip_accents(word).lower()
        if low in STOPWORDS:
            continue
        if len(low) < 2 and not any(ch.isdigit() for ch in low):
            continue
        if low not in seen:
            seen.add(low)
            result.append(low)
    if not result:
        for word in words:
            low = strip_accents(word).lower()
            if len(low) >= 2 and low not in seen:
                seen.add(low)
                result.append(low)
    return result


def _should_skip(rel: str) -> bool:
    parts = rel.split("/")
    if any(part.startswith(".") for part in parts):
        return True
    skip = ("_templates/", "_lint/", "_rules/", "journal/", "interviews/", "meetings/", "tasks/")
    return any(rel.startswith(prefix) for prefix in skip)


def _strip_frontmatter(text: str) -> str:
    if text.startswith("---"):
        end = text.find("\n---", 3)
        if end != -1:
            return text[end + 4 :].lstrip("\n")
    return text


def _snippet(text: str, kws: list[str], size: int = 180) -> str:
    flat = " ".join(_strip_frontmatter(text).split())
    low = strip_accents(flat).lower()
    pos = -1
    for kw in kws:
        pos = low.find(kw)
        if pos >= 0:
            break
    if pos < 0:
        return flat[:size] + ("..." if len(flat) > size else "")
    start = max(0, pos - 60)
    piece = flat[start : start + size]
    if start > 0:
        piece = "..." + piece
    if start + size < len(flat):
        piece += "..."
    return piece


def local_search(question: str, vault: Path | None = None, limit: int = 8) -> dict:
    """Procura notas e pastas do vault ligadas às palavras-chave da pergunta.

    Devolve:
      {"keywords": [...], "folders": [{"path": ..., "score": ...}], "notes": [...]}
    """
    kws = keywords(question)
    root = (vault or nb.VAULT).expanduser()
    result: dict = {"keywords": kws, "folders": [], "notes": []}
    try:
        root_resolved = root.resolve()
    except OSError:
        root_resolved = root
    if not kws or not root_resolved.is_dir():
        return result

    folder_scores: dict[str, int] = {}
    notes: list[dict] = []

    for path in sorted(root_resolved.rglob("*.md")):
        try:
            rel = path.resolve().relative_to(root_resolved).as_posix()
        except ValueError:
            continue
        if path.is_symlink() or _should_skip(rel):
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        rel_low = strip_accents(rel).lower()
        parts = rel.split("/")
        dir_parts = [strip_accents(p).lower() for p in parts[:-1]]
        stem = strip_accents(path.stem).lower()
        heading = ""
        for line in text.splitlines():
            if line.strip().startswith("#"):
                heading = strip_accents(line.strip().lstrip("# ")).lower()
                break
        content_low = strip_accents(text).lower()

        score = 0
        matched: list[str] = []
        for kw in kws:
            hit = False
            for depth, part in enumerate(dir_parts):
                if part == kw or (len(kw) >= 3 and kw in part) or (len(part) >= 3 and part in kw):
                    score += 6
                    folder = "/".join(parts[: depth + 1])
                    folder_scores[folder] = folder_scores.get(folder, 0) + 6
                    hit = True
            if kw in stem:
                score += 4
                hit = True
            if kw in heading:
                score += 3
                hit = True
            count = min(content_low.count(kw), 4)
            if count:
                score += count
                hit = True
            if kw in rel_low:
                hit = True
            if hit and kw not in matched:
                matched.append(kw)

        if score > 0 and matched:
            all_kw_bonus = 5 if len(matched) == len(kws) and len(kws) > 1 else 0
            total = score + all_kw_bonus
            notes.append(
                {
                    "path": rel,
                    "score": total,
                    "matched": matched,
                    "snippet": _snippet(text, kws),
                }
            )

    # Pastas existentes que combinam com as palavras-chave (as mais fortes primeiro).
    # Ignora a raiz do vault e pastas genéricas demais.
    folders = [
        {"path": folder, "score": score}
        for folder, score in folder_scores.items()
        if "/" in folder or folder not in ("inbox",)
    ]
    folders.sort(key=lambda row: (-row["score"], row["path"]))
    notes.sort(key=lambda row: (-row["score"], row["path"]))

    result["folders"] = folders[:limit]
    result["notes"] = notes[:limit]
    return result


def pick_existing_folder(question: str, hits: dict, vault: Path | None = None) -> str | None:
    """Devolve a pasta existente mais adequada ao assunto, ou None."""
    kws = hits.get("keywords") or keywords(question)
    root = (vault or nb.VAULT).expanduser().resolve()
    for row in hits.get("folders", []):
        folder = row["path"]
        parts = [strip_accents(p).lower() for p in folder.split("/")]
        # A pasta precisa ter o nome ligado a alguma palavra-chave (não só conteúdo).
        if any(
            kw == part or (len(kw) >= 3 and kw in part) or (len(part) >= 3 and part in kw)
            for kw in kws
            for part in parts
        ):
            candidate = root / folder
            if candidate.is_dir():
                return folder
    return None


def topic_slug(question: str, kws: list[str]) -> str:
    """Escolhe um slug curto para a pasta nova (ex.: 'cilium', 'mutual-authentication')."""
    # Se houver palavra com maiúscula no meio/original (nome próprio), prefere ela.
    words = re.findall(r"[0-9A-Za-zÀ-ÖØ-öø-ÿ][0-9A-Za-zÀ-ÖØ-öø-ÿ_-]*", question)
    proper = [
        strip_accents(w).lower()
        for i, w in enumerate(words)
        if i > 0
        and w[:1].isupper()
        and strip_accents(w).lower() in kws
    ]
    if proper:
        return slugify(proper[0])
    if kws:
        return slugify("-".join(kws[:3]))
    return "nota"


def resolve_topic_folder(
    question: str, vault: Path | None = None, hits: dict | None = None
) -> dict:
    """Resolve a pasta de destino do assunto, sem recriar pasta existente.

    Devolve {"path": Path, "relpath": str, "existed": bool, "created": bool, "topic": str,
             "matched_folder": bool}.
    """
    root = (vault or nb.VAULT).expanduser().resolve()
    hits = hits if hits is not None else local_search(question, vault=root)
    existing = pick_existing_folder(question, hits, vault=root)
    if existing:
        return {
            "path": root / existing,
            "relpath": existing,
            "existed": True,
            "created": False,
            "topic": Path(existing).name,
            "matched_folder": True,
        }

    topic = topic_slug(question, hits.get("keywords") or [])
    rel = f"study/{topic}"
    folder = root / rel
    return {
        "path": folder,
        "relpath": rel,
        "existed": folder.is_dir(),
        "created": False,
        "topic": topic,
        "matched_folder": False,
    }


def ensure_folder(target: dict) -> None:
    """Cria a pasta só se ainda não existir (registra created quando cria)."""
    folder: Path = target["path"]
    if folder.is_dir():
        target["existed"] = True
        target["created"] = False
        return
    folder.mkdir(parents=True, exist_ok=True)
    target["existed"] = False
    target["created"] = True


def note_relpath(folder: Path, topic: str, vault: Path | None = None) -> Path:
    """Nome de nota nova dentro da pasta, sem sobrescrever nada existente."""
    base = f"{slugify(topic)}-notebooklm"
    candidate = folder / f"{base}.md"
    n = 2
    while candidate.exists():
        candidate = folder / f"{base}-{n}.md"
        n += 1
    return candidate
