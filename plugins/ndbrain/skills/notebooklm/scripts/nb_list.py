#!/usr/bin/env python3
"""nb_list.py — comando `nb.py list`: lista os cadernos da conta e o mapeamento local."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_common as nb  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    argparse.ArgumentParser(
        prog="nb.py list", description="Lista os cadernos do NotebookLM."
    ).parse_args(argv)

    nb.require_cli()
    ok, payload = nb.auth_check()
    if not ok:
        nb.eprint(nb.auth_help(payload))
        return 2

    rows = nb.list_notebooks()
    if not rows:
        print("Nenhum caderno na conta. Crie o primeiro com:")
        print('  python3 scripts/nb.py sync - study --create --dry-run')
        return 0

    state = nb.load_state()
    print(f"{len(rows)} caderno(s) na conta:")
    for row in rows:
        nid = row.get("id")
        entry = state.get("notebooks", {}).get(nid)
        mapped = f"  [{len(entry.get('sources', {}))} notas mapeadas localmente]" if entry else ""
        print(f"  - {row.get('title')} ({nid}){mapped}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
