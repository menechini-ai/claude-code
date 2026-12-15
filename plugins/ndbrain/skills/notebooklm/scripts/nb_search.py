#!/usr/bin/env python3
"""nb_search.py — comando `nb.py search`: busca trechos nas fontes de um caderno.

Usa a busca de passagens indexadas do NotebookLM (`source search`), que é
diferente de `ask`: devolve trechos que batem com os termos, sem síntese.

Uso:
  nb.py search - "mutual authentication"
  nb.py search "SecondBrain" "gateway api" --limit 5
  nb.py search - "hubble" --json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_common as nb  # noqa: E402


def wikilink(relpath: str) -> str:
    return f"[[{relpath[:-3] if relpath.endswith('.md') else relpath}]]"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="nb.py search", description="Busca trechos nas fontes de um caderno do NotebookLM."
    )
    parser.add_argument("notebook", help='Título ou id do caderno; "-" usa o notebook_padrao do config')
    parser.add_argument("query", nargs="+", help="Termos da busca (use aspas)")
    parser.add_argument("--limit", type=int, default=8, help="Máximo de trechos (padrão 8)")
    parser.add_argument("--json", action="store_true", help="Imprime o JSON bruto da CLI")
    args = parser.parse_args(argv)

    query = " ".join(args.query).strip()
    if not query:
        nb.eprint("Busca vazia.")
        return 2

    nb.require_cli()
    ok, payload = nb.auth_check()
    if not ok:
        nb.eprint(nb.auth_help(payload))
        return 2

    notebook = nb.resolve_notebook(args.notebook)
    nb_id = notebook["id"]
    result = nb.run_cli(
        ["source", "search", query, "-n", nb_id, "--limit", str(args.limit), "--json"],
        timeout=180,
    )
    rows = result if isinstance(result, list) else nb.items(result, "results", "chunks")
    rows = [r for r in rows if isinstance(r, dict)]

    if args.json:
        print(json.dumps(rows, ensure_ascii=False, indent=2))
        return 0

    if not rows:
        print("Nenhum trecho encontrado.")
        return 0

    state = nb.load_state()
    for i, row in enumerate(rows[: args.limit], 1):
        sid = row.get("source_id")
        rel = nb.source_id_to_path(state, nb_id, sid) if sid else None
        ext = nb.external_source_info(state, nb_id, sid) if sid else None
        if rel:
            where = wikilink(rel)
        elif ext:
            title = ext.get("title") or sid or "fonte externa"
            origin = ext.get("origin")
            where = f"{title} — {origin}" if origin else str(title)
        else:
            where = sid or "fonte desconhecida"
        rank = row.get("rank")
        suffix = f" (rank {rank})" if rank is not None else ""
        text = " ".join(str(row.get("text", "")).split())
        if len(text) > 400:
            text = text[:397] + "..."
        print(f"{i}. {where}{suffix}")
        if text:
            print(f"   {text}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except nb.CliError as exc:
        nb.eprint(f"Erro: {exc}")
        raise SystemExit(1) from exc
