#!/usr/bin/env python3
"""nb.py — comando único da skill ndbrain.

Comandos:
  setup    configura CLI, vault e login; salva ~/.config/ndbrain/config.toml
  auth     verifica / faz / renova o login do NotebookLM
  sync     envia e atualiza notas do vault num caderno
  add      adiciona fonte externa: URL/YouTube, arquivo, Drive, texto ou pesquisa
  search   busca trechos nas fontes de um caderno (source search)
  ask      pergunta ao caderno e recebe resposta citada
  pull     gera e baixa um artefato (report, mind-map, quiz, flashcards, audio,
           video, slide-deck, infographic); --latest só baixa o mais recente
  templates  garante os modelos do Obsidian (_templates/) no cofre; só instala os que faltam
  list     lista os cadernos da conta e o mapeamento local
  colecao  coleções do NotebookLM: listar, ver cadernos sem coleção, adicionar (list, pendentes, add)
  status   o que mudou no vault e nos cadernos desde o último sync (só lê)
  doctor   diagnóstico completo (CLI, config, login, vault, limites)

Rode `python3 scripts/nb.py <comando> --help` para as opções de cada um.
Cada comando tem uma referência em `references/<comando>.md` para o agente carregar só o que precisa.
"""

from __future__ import annotations

import importlib
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_common as nb  # noqa: E402

COMMANDS = {
    "setup": "nb_setup",
    "auth": "nb_auth",
    "sync": "nb_sync",
    "add": "nb_add",
    "search": "nb_search",
    "ask": "nb_ask",
    "pull": "nb_pull",
    "colecao": "nb_colecao",
    "templates": "nb_templates",
    "list": "nb_list",
    "status": "nb_status",
    "doctor": "nb_doctor",
}


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in ("-h", "--help", "help"):
        print(__doc__.strip())
        return 0
    cmd = args[0]
    if cmd not in COMMANDS:
        nb.eprint(f"Comando desconhecido: {cmd}\n")
        print(__doc__.strip(), file=sys.stderr)
        return 2
    module = importlib.import_module(COMMANDS[cmd])
    try:
        code = module.main(args[1:])
    except nb.CliError as exc:
        nb.eprint(f"Erro: {exc}")
        return 1
    except KeyboardInterrupt:
        return 130
    return int(code or 0)


if __name__ == "__main__":
    raise SystemExit(main())
