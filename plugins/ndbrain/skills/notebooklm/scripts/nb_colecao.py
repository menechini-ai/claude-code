#!/usr/bin/env python3
"""colecao — coleções do NotebookLM (grupos de cadernos da conta).

  nb.py colecao list                          coleções, cadernos de cada uma e cadernos sem coleção
  nb.py colecao pendentes                     só os cadernos que não estão em nenhuma coleção
  nb.py colecao add CADERNO COLECAO           põe o caderno numa coleção que já existe
  nb.py colecao add CADERNO COLECAO --create  cria a coleção e põe o caderno nela

Um caderno pertence a no máximo uma coleção: adicionar a outra o move. O agente nunca escolhe a
coleção sozinho quando nenhuma casa com o caderno: pergunta ao usuário (ver references/colecoes.md).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_common as nb  # noqa: E402


def collection_members() -> dict[str, list[dict]]:
    """{nome da coleção: [{id, title}, ...]} de todas as coleções da conta."""
    return {
        str(c.get("name")): nb.collection_notebooks(str(c.get("id")))
        for c in nb.list_collections()
    }


def uncollected(notebooks: list[dict], members: dict[str, list[dict]]) -> list[dict]:
    placed = {m.get("id") for rows in members.values() for m in rows}
    return [n for n in notebooks if n.get("id") not in placed]


def announce_created(folders: list[str] | None = None) -> None:
    """Depois de criar caderno: põe na coleção mapeada em `[colecoes]` ou manda perguntar ao usuário."""
    created = list(nb.CREATED_THIS_RUN)
    nb.CREATED_THIS_RUN.clear()
    for notebook in created:
        title = str(notebook.get("title") or notebook.get("id"))
        wanted = next((c for c in (nb.collection_for_folder(f) for f in folders or []) if c), None)
        try:
            existing = [str(c.get("name")) for c in nb.list_collections()]
            if wanted and wanted.casefold() in {e.casefold() for e in existing}:
                nb.add_to_collection(wanted, [str(notebook["id"])])
                print(f"Coleção: {title!r} entrou em {wanted!r} (mapeada em [colecoes]).")
                continue
        except nb.CliError as exc:
            # O caderno já foi criado: não derruba o comando por causa da coleção.
            nb.eprint(f"Aviso: não deu para conferir as coleções ({exc}).")
            print(f"\nCOLEÇÃO PENDENTE: o caderno {title!r} foi criado e não está em nenhuma coleção.")
            print(f'  Depois, resolva com: python3 scripts/nb.py colecao add "{title}" "<coleção>" [--create]')
            continue
        print(f"\nCOLEÇÃO PENDENTE: o caderno {title!r} foi criado e não está em nenhuma coleção.")
        if wanted:
            print(f"A pasta está mapeada para a coleção {wanted!r}, que ainda não existe.")
        print("Antes de qualquer outra ação, pergunte ao usuário: adicionar a uma coleção que já existe ou criar uma nova?")
        print(f"  Coleções existentes: {', '.join(existing) if existing else '(nenhuma)'}")
        print(f'  Existente: python3 scripts/nb.py colecao add "{title}" "<coleção>"')
        print(f'  Nova:      python3 scripts/nb.py colecao add "{title}" "<nome novo>" --create')


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="nb.py colecao", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("list", help="Coleções, seus cadernos e os cadernos sem coleção")
    sub.add_parser("pendentes", help="Cadernos que não estão em nenhuma coleção")
    add = sub.add_parser("add", help="Põe um caderno numa coleção")
    add.add_argument("notebook", help="Título exato ou id do caderno")
    add.add_argument("collection", help="Nome da coleção")
    add.add_argument("--create", action="store_true", help="Cria a coleção se ela não existir")
    args = parser.parse_args(argv)

    nb.require_cli()
    ok, payload = nb.auth_check()
    if not ok:
        nb.eprint(nb.auth_help(payload))
        return 1
    if args.action == "add":
        notebook = nb.resolve_notebook(args.notebook, exact=True)
        created = nb.add_to_collection(args.collection, [str(notebook["id"])], create=args.create)
        print(f"{notebook.get('title')!r} agora está na coleção {created!r}.")
        return 0

    members = collection_members()
    pending = uncollected(nb.list_notebooks(), members)
    if args.action == "list":
        print(f"{len(members)} coleção(ões):")
        for name, rows in members.items():
            print(f"  - {name} ({len(rows)})")
            for row in rows:
                print(f"      {row.get('title')}")
    if pending or args.action == "pendentes":
        print(f"Sem coleção ({len(pending)}):")
        for row in pending:
            print(f"  - {row.get('title')} ({row.get('id')})")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except nb.CliError as exc:
        nb.eprint(f"Erro: {exc}")
        raise SystemExit(1) from exc
