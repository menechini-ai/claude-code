#!/usr/bin/env python3
"""nb_auth.py — comando `nb.py auth`: verifica, faz ou renova o login do NotebookLM.

Uso:
  nb.py auth             # verifica o login (auth check --test)
  nb.py auth check       # idem
  nb.py auth login       # abre o navegador para login Google
  nb.py auth refresh     # renova os cookies sem abrir o navegador
  nb.py auth --profile work check
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_common as nb  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="nb.py auth", description="Verifica, faz ou renova o login do NotebookLM."
    )
    parser.add_argument("action", nargs="?", choices=("check", "login", "refresh"), default="check")
    parser.add_argument("--profile", "-p", help="Perfil Google alternativo (NOTEBOOKLM_PROFILE)")
    args = parser.parse_args(argv)

    nb.require_cli()
    prefix = ["-p", args.profile] if args.profile else []

    if args.action == "login":
        if not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
            nb.eprint("Sem ambiente gráfico (DISPLAY/WAYLAND_DISPLAY) para abrir o navegador.")
            nb.eprint("Rode num terminal com tela: notebooklm login")
            nb.eprint("Ou importe cookies: notebooklm login --browser-cookies chrome")
            return 2
        print("Abrindo o navegador para o login Google... faça login na janela que abrir.")
        proc = subprocess.run([nb.CLI, *prefix, "login"])
        if proc.returncode != 0:
            nb.eprint(f"`notebooklm login` terminou com código {proc.returncode}.")
            return 1
    elif args.action == "refresh":
        proc = subprocess.run(
            [nb.CLI, *prefix, "auth", "refresh", "--quiet"],
            capture_output=True,
            text=True,
            timeout=180,
        )
        if proc.returncode != 0:
            nb.eprint("Falha ao renovar:", (proc.stderr or proc.stdout or "").strip())
            nb.eprint("Tente `nb.py auth login` num terminal com tela.")
            return 1

    ok, payload = nb.auth_check(profile=args.profile)
    if ok:
        print("[ok] login do NotebookLM válido")
        return 0
    print("[ERRO] login ausente, expirado ou inválido")
    print(nb.auth_help(payload))
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
