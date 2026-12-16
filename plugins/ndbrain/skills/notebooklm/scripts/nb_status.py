#!/usr/bin/env python3
"""nb_status.py — comando `nb.py status`: o que mudou no vault e nos cadernos desde o último sync.

Só lê: não envia, não cria e não apaga nada. Compara as notas do vault com o estado guardado
(sha256 em state.json) e, se houver login, o número de fontes de cada caderno com o que o sync rastreia.

Uso:
  nb_status.py            # vault + cadernos (usa a rede só para contar fontes)
  nb_status.py --local    # só o vault, sem rede nem login
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_common as nb  # noqa: E402
import nb_sync  # noqa: E402


def vault_diff(files: dict[str, Path], sources: dict) -> tuple[int, int, int]:
    """(novas, alteradas, removidas) de um caderno: vault elegível contra o estado guardado."""
    new = changed = 0
    for rel, path in files.items():
        meta = sources.get(rel)
        if not meta:
            new += 1
        elif meta.get("sha256") != nb_sync.sha256_file(path):
            changed += 1
    removed = sum(1 for rel in sources if rel not in files)
    return new, changed, removed


def eligible(folders: list[str]) -> dict[str, Path]:
    files = nb_sync.collect_files(nb.VAULT, folders, [])
    return {rel: p for rel, p in files.items() if not nb_sync.has_secret_marker(p)}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="nb.py status", description="Mostra o que mudou no vault e nos cadernos desde o último sync."
    )
    parser.add_argument("--local", action="store_true", help="Só o vault: sem rede e sem login")
    args = parser.parse_args(argv)

    state = nb.load_state()
    notebooks: dict = state.get("notebooks", {})
    remote_ok = False
    if not args.local:
        nb.require_cli()
        ok, payload = nb.auth_check()
        if not ok:
            nb.eprint(nb.auth_help(payload))
            return 2
        remote_ok = True

    topics = {title: folders for title, folders, _ in nb_sync.group_by_topic(nb.VAULT, list(nb_sync.DEFAULT_TOPS), [])}
    print(f"{len(notebooks)} caderno(s) mapeado(s):")
    seen: set[str] = set()
    for nid, entry in notebooks.items():
        title = entry.get("title") or nid
        sources: dict = entry.get("sources", {})
        seen.add(title)
        folders = topics.get(title) or sorted({rel.split("/")[0] for rel in sources}) or []
        files = eligible(folders) if folders else {}
        new, changed, removed = vault_diff(files, sources)
        remote = ""
        if remote_ok:
            try:
                remote = f" | no caderno: {len(nb.source_rows(nid))}"
            except nb.CliError:
                remote = " | no caderno: ?"
        print(f"  - {title} ({nid})  [novas: {new} | alteradas: {changed} | removidas: {removed}"
              f" | rastreadas: {len(sources)}{remote}]")
    for title, folders in topics.items():
        if title not in seen:
            print(f"  + {title}  [novo: {len(eligible(folders))} notas]")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
