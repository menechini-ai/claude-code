#!/usr/bin/env python3
"""nb_templates.py — comando `nb.py templates`: garante os modelos do Obsidian no cofre.

Uso:
  nb.py templates              instala em <cofre>/_templates/ os modelos que faltam
  nb.py templates --check      só mostra o que falta (não grava nada)
  nb.py templates --list       lista os modelos que a skill traz

Nunca sobrescreve um modelo que já existe: o do cofre é a definição do formato; os da skill
(`templates/`) são só o padrão para quando faltar.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_common as nb  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="nb.py templates", description="Garante os modelos do Obsidian (_templates/) no cofre."
    )
    parser.add_argument("--check", action="store_true", help="Só mostra o que falta, sem gravar")
    parser.add_argument("--list", action="store_true", help="Lista os modelos que a skill traz")
    args = parser.parse_args(argv)

    bundled = nb.bundled_templates()
    if not bundled:
        nb.eprint(f"Erro: a skill não traz modelos em {nb.TEMPLATES_DIR}.")
        return 1
    if args.list:
        for name in sorted(bundled):
            print(f"  {name}")
        return 0

    vault = nb.VAULT.expanduser()
    if not vault.is_dir():
        nb.eprint(f"Erro: vault não encontrado em {vault} (defina SECOND_BRAIN_VAULT ou rode `nb.py setup`).")
        return 1

    missing = nb.missing_templates(vault)
    if args.check or not missing:
        if missing:
            print(f"Faltam {len(missing)} modelo(s) em {vault / '_templates'}: {', '.join(missing)}")
            print("Instale com: python3 scripts/nb.py templates")
            return 1
        print(f"[ok] os {len(bundled)} modelos já estão em {vault / '_templates'}")
        return 0

    try:
        created = nb.install_templates(vault)
    except OSError as exc:
        nb.eprint(f"Erro: não consegui gravar os modelos em {vault / '_templates'}: {exc}")
        return 1
    print(f"Instalados {len(created)} modelo(s) em {vault / '_templates'}: {', '.join(created)}")
    print("Os que já existiam não foram tocados.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
