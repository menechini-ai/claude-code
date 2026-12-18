#!/usr/bin/env python3
"""nb_doctor.py — diagnóstico da skill ndbrain."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_common as nb  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    problems = 0
    print("== ndbrain: diagnóstico ==")

    # 1. CLI
    try:
        version = nb.cli_version()
        print(f"[ok] CLI: {version}")
    except SystemExit:
        problems += 1
        print("[ERRO] CLI `notebooklm` não encontrada. Instale: uv tool install \"notebooklm-py[browser]\"")
        return 1
    except Exception as exc:  # noqa: BLE001
        problems += 1
        print(f"[ERRO] CLI: {exc}")
        return 1

    # 2. Login
    ok, payload = nb.auth_check()
    if ok:
        print("[ok] login válido (auth check --test)")
    else:
        problems += 1
        print("[ERRO] login inválido ou expirado.")
        print(nb.auth_help(payload))

    # 2b. Config
    if nb.CONFIG_FILE.exists():
        print(f"[ok] config: {nb.CONFIG_FILE}")
    else:
        print(f"[--] config ainda não existe (rode `nb.py setup`): {nb.CONFIG_FILE}")

    # 3. vault
    vault = nb.VAULT
    if vault.is_dir():
        notes = len(list(vault.rglob("*.md")))
        print(f"[ok] vault: {vault} ({notes} notas .md)")
    else:
        problems += 1
        print(f"[ERRO] vault não encontrado em {vault} (defina SECOND_BRAIN_VAULT)")

    # 3b. Modelos do Obsidian
    if vault.is_dir():
        faltam = nb.missing_templates(vault)
        if faltam:
            problems += 1
            print(f"[ERRO] faltam {len(faltam)} modelo(s) em _templates/: {', '.join(faltam)}")
            print("       instale com: python3 scripts/nb.py templates")
        else:
            print(f"[ok] modelos do Obsidian: {len(nb.bundled_templates())} em _templates/")

    # 4. Estado local
    state = nb.load_state()
    if nb.STATE_FILE.exists():
        print(f"[ok] estado: {nb.STATE_FILE} ({len(state['notebooks'])} caderno(s) mapeado(s))")
    else:
        print(f"[--] estado ainda vazio (será criado no primeiro nb_sync.py): {nb.STATE_FILE}")

    if not ok:
        return 1

    # 5. Cadernos remotos
    try:
        rows = nb.list_notebooks()
        print(f"[ok] {len(rows)} caderno(s) na conta:")
        for row in rows:
            print(f"     - {row.get('title')} ({row.get('id')})")
    except Exception as exc:  # noqa: BLE001
        problems += 1
        print(f"[ERRO] listar cadernos: {exc}")
        rows = []

    # 6. Fontes dos cadernos mapeados x limite grátis
    for nb_id, entry in state["notebooks"].items():
        try:
            sources = nb.source_rows(nb_id)
            count = len(sources)
            flag = "ok" if count <= nb.FREE_TIER_SOURCE_LIMIT else "ATENÇÃO"
            print(
                f"[{flag}] {entry.get('title', nb_id)}: {count} fonte(s) no servidor "
                f"(limite grátis {nb.FREE_TIER_SOURCE_LIMIT})"
            )
        except Exception as exc:  # noqa: BLE001
            print(f"[--] {entry.get('title', nb_id)}: não deu para ler fontes ({exc})")

    print("Resultado:", "tudo certo" if problems == 0 else f"{problems} problema(s) encontrado(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
