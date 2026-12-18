#!/usr/bin/env python3
"""Ambiente compartilhado dos testes offline: cofre temporário e CLI falsa.

Importe este módulo ANTES de `nb_common`: ele define as variáveis de ambiente que
o `nb_common` lê no import. Nada vai para a nuvem.
"""
import contextlib
import io
import os
import stat
import sys
import tempfile
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
TMP = tempfile.TemporaryDirectory()
VAULT = Path(TMP.name) / "vault"
for d in ("study/cilium", "inbox", "journal", "study/queue"):
    (VAULT / d).mkdir(parents=True)
(VAULT / "study/cilium/intro.md").write_text("# Cilium\nTexto normal.\n")
(VAULT / "study/cilium/chave.md").write_text("token ghp_abc123\n")
(VAULT / "journal/hoje.md").write_text("diario\n")
(VAULT / "study/queue/plano.md").write_text("plano\n")

FAKE = Path(TMP.name) / "notebooklm"
CALLS = Path(TMP.name) / "calls.log"
# auth check responde "ok"; qualquer outro comando é registrado e falha.
FAKE.write_text(
    "#!/bin/sh\n"
    'case "$1" in\n'
    '  auth) echo \'{"status":"ok","checks":{"token_fetch":true}}\'; exit 0;;\n'
    "esac\n"
    f'echo "$@" >> "{CALLS}"\nexit 1\n'
)
FAKE.chmod(FAKE.stat().st_mode | stat.S_IEXEC)

os.environ.update(
    SECOND_BRAIN_VAULT=str(VAULT),
    NOTEBOOKLM_BRAIN_CONFIG=str(Path(TMP.name) / "config.toml"),
    NOTEBOOKLM_BRAIN_HOME=str(Path(TMP.name) / "home"),
    NOTEBOOKLM_BIN=str(FAKE),
)
sys.path.insert(0, str(ROOT / "scripts"))
import nb_common as nb  # noqa: E402


def run_main(module, argv, cli=None, login_ok=True):
    """Roda `module.main(argv)` capturando saída.

    `cli(args, **kw)` substitui `nb.run_cli` (devolve o JSON da CLI); `login_ok` fixa o
    resultado de `auth_check`. Devolve (código, stdout, stderr, chamadas).
    """
    calls = []

    def fake_cli(args, **kw):
        calls.append(list(args))
        if cli is None:
            raise AssertionError(f"chamada inesperada à CLI: {args}")
        return cli(args, **kw)

    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err), \
            mock.patch.object(nb, "run_cli", fake_cli), \
            mock.patch.object(nb, "auth_check", lambda profile=None: (login_ok, {"status": "ok" if login_ok else "error"})):
        try:
            code = module.main(argv)
        except SystemExit as exc:
            code = exc.code if isinstance(exc.code, int) else 1
            if isinstance(exc.code, str):
                err.write(exc.code)
    return code, out.getvalue(), err.getvalue(), calls


def reset_state():
    """Apaga o estado local de teste (fica dentro do diretório temporário)."""
    nb.STATE_FILE.unlink(missing_ok=True)


@contextlib.contextmanager
def temp_vault(files):
    """Cofre temporário só para um teste: troca `nb.VAULT` e devolve a raiz."""
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp).resolve()
        for rel, text in files.items():
            p = root / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text)
        with mock.patch.object(nb, "VAULT", root):
            yield root
