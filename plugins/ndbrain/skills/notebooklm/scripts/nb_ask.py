#!/usr/bin/env python3
"""nb_ask.py — pergunta ao caderno do NotebookLM e devolve resposta citada.

Uso:
  nb_ask.py "SecondBrain" "o que já estudei sobre Cilium?"
  nb_ask.py "SecondBrain" "pergunta" --save inbox/resposta-cilium.md
  nb_ask.py "SecondBrain" "me fala sobre Cilium" --auto-save
  nb_ask.py "SecondBrain" "pergunta" --show-sources

Antes de chamar o NotebookLM, faz uma busca local no vault (nb_local) para
mostrar notas e pasta existentes do assunto. Com --auto-save, escolhe a pasta
já existente (ex.: study/cilium) sem recriá-la, ou cria study/<assunto>/ se não
existir, e salva a resposta como nota NOVA lá dentro (nunca sobrescreve).
A resposta sai sempre com as fontes citadas em [[wikilinks]].
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_common as nb  # noqa: E402
import nb_local  # noqa: E402


def wikilink(relpath: str) -> str:
    return f"[[{relpath[:-3] if relpath.endswith('.md') else relpath}]]"


def resolve_references(notebook_id: str, references: list, state: dict) -> list[dict]:
    resolved: list[dict] = []
    missing: list[dict] = []
    for ref in references:
        if not isinstance(ref, dict):
            continue
        sid = ref.get("source_id")
        number = ref.get("citation_number") or ref.get("number")
        rel = nb.source_id_to_path(state, notebook_id, sid) if sid else None
        row = {
            "number": number,
            "source_id": sid,
            "relpath": rel,
            "title": None,
            "wikilink": None,
            "origin": None,
        }
        ext = nb.external_source_info(state, notebook_id, sid) if sid else None
        if ext:
            row["origin"] = ext.get("origin")
            row["title"] = ext.get("title")
        if rel:
            row["title"] = rel
            row["wikilink"] = wikilink(rel)
        else:
            missing.append(row)
        resolved.append(row)

    if missing:
        # Fonte que não veio pelo nb_sync (URL, PDF, Drive, caderno antigo): busca o título.
        try:
            titles = {r.get("id"): r.get("title") for r in nb.source_rows(notebook_id)}
        except Exception:  # noqa: BLE001 - não é fatal
            titles = {}
        for row in missing:
            row["title"] = titles.get(row["source_id"]) or row["title"] or row["source_id"] or "fonte desconhecida"
    return resolved


def ref_label(ref: dict) -> str:
    if ref.get("wikilink"):
        return str(ref["wikilink"])
    title = str(ref.get("title") or "fonte")
    origin = ref.get("origin")
    if origin and str(origin) not in title:
        return f"{title} — {origin}"
    return title


def build_note(notebook_title: str, notebook_id: str, question: str, answer: str,
               refs: list[dict], created: str, related: list[dict] | None = None) -> str:
    lines = [
        "---",
        "kind: note",
        "tier: episodic",
        "source: notebooklm",
        f"notebook: {json.dumps(notebook_title, ensure_ascii=False)}",
        f"notebook_id: {json.dumps(notebook_id, ensure_ascii=False)}",
        f"question: {json.dumps(question, ensure_ascii=False)}",
        f"created: {created}",
        "---",
        f"# {question}",
        "",
        answer.strip(),
    ]
    if refs:
        lines += ["", "## Fontes citadas"]
        seen: set[tuple] = set()
        for ref in refs:
            number = ref.get("number")
            label = ref_label(ref)
            line = f"- [{number}] {label}" if number else f"- {label}"
            if line not in seen:
                seen.add(line)
                lines.append(line)
    if related:
        lines += ["", "## Notas relacionadas no vault"]
        seen_rel: set[str] = set()
        for row in related:
            rel = row.get("path")
            if not rel or rel in seen_rel:
                continue
            seen_rel.add(rel)
            lines.append(f"- {wikilink(rel)}")
    lines.append("")
    return "\n".join(lines)


def print_local_report(question: str, hits: dict, target: dict | None) -> None:
    notes = hits.get("notes") or []
    folders = hits.get("folders") or []
    if not notes and not folders:
        print("vault local: nada encontrado sobre o assunto.")
    else:
        print("vault local:")
        if target is not None:
            if target.get("matched_folder"):
                print(f"  pasta existente (não recriada): {target['relpath']}/")
            elif target.get("existed"):
                print(f"  pasta existente (não recriada): {target['relpath']}/")
            else:
                print(f"  pasta será criada: {target['relpath']}/")
        elif folders:
            top = folders[0]["path"]
            print(f"  pasta encontrada: {top}/")
        for row in notes[:5]:
            print(f"  nota: {wikilink(row['path'])} — {row.get('snippet', '')}")
    print()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="nb.py ask", description="Pergunta a um caderno do NotebookLM."
    )
    parser.add_argument("notebook", help='Título ou id do caderno; "-" usa o notebook_padrao do config')
    parser.add_argument("question", nargs="+", help="A pergunta (use aspas)")
    parser.add_argument("--save", metavar="CAMINHO",
                        help="Grava a resposta como nota nova (relativo ao vault; nome solto vai para inbox/)")
    parser.add_argument("--auto-save", action="store_true",
                        help=("Busca no vault antes, usa a pasta existente do assunto "
                              "(ou cria study/<assunto>/) e salva a nota nova nela"))
    parser.add_argument("--new", action="store_true",
                        help="Começa conversa nova (APAGA a conversa atual do caderno; exige --yes)")
    parser.add_argument("--yes", "-y", action="store_true", help="Confirma o --new")
    parser.add_argument("--show-sources", action="store_true", help="Só lista as fontes citadas")
    parser.add_argument("--timeout", type=int, default=180)
    args = parser.parse_args(argv)

    question = " ".join(args.question).strip()
    if not question:
        nb.eprint("Pergunta vazia.")
        return 2
    if args.new and not args.yes:
        nb.eprint("--new apaga a conversa atual do caderno no servidor. Repita com --new --yes se for isso mesmo.")
        return 2
    if args.save and args.auto_save:
        nb.eprint("Use --save CAMINHO ou --auto-save, não os dois.")
        return 2

    # 1. Sempre pesquisa primeiro no vault local: notas e pasta do assunto.
    hits = nb_local.local_search(question)
    target: dict | None = None
    if args.auto_save:
        target = nb_local.resolve_topic_folder(question, hits=hits)

    out: Path | None = None
    if args.save:
        out = nb.resolve_vault_output(args.save, args.notebook)
        if out.suffix.lower() != ".md":
            out = out.with_suffix(".md")
        if out.exists():
            nb.eprint(f"Erro: {out} já existe. A skill nunca sobrescreve nota; escolha outro nome.")
            return 1

    if not args.show_sources:
        print_local_report(question, hits, target)

    nb.require_cli()
    ok, payload = nb.auth_check()
    if not ok:
        nb.eprint(nb.auth_help(payload))
        return 2

    notebook = nb.resolve_notebook(args.notebook)
    nb_id = notebook["id"]
    nb_title = str(notebook.get("title") or args.notebook)

    if target is not None:
        # Caderno de assunto (ex.: mapeado em [cadernos]) grava na pasta dele, não na adivinhada pela pergunta.
        folder_rel = nb.topic_folder(nb_title)
        if folder_rel:
            folder = nb.VAULT.expanduser().resolve() / folder_rel
            target = {
                "path": folder,
                "relpath": folder_rel,
                "existed": folder.is_dir(),
                "created": False,
                "topic": Path(folder_rel).name,
                "matched_folder": True,
            }

    cmd =["ask", "-n", nb_id, "--json", "--prompt-file", "-"]
    if args.new:
        cmd += ["--new", "-y"]
    data = nb.run_cli(cmd, input_text=question, timeout=args.timeout)
    if not isinstance(data, dict):
        nb.eprint(f"Resposta inesperada do ask: {data!r}")
        return 1
    answer = data.get("answer") or data.get("response") or data.get("text")
    if not answer:
        nb.eprint(f"O ask não trouxe resposta: {data!r}")
        return 1
    references = data.get("references") or []
    state = nb.load_state()
    refs = resolve_references(nb_id, references, state)

    if not args.show_sources:
        print(answer.strip())
        if refs:
            print("\nFontes citadas:")
            seen: set[str] = set()
            for ref in refs:
                number = ref.get("number")
                label = ref_label(ref)
                line = f"- [{number}] {label}" if number else f"- {label}"
                if line not in seen:
                    seen.add(line)
                    print(line)
    else:
        for ref in refs:
            print(f"- [{ref.get('number')}] {ref_label(ref)}")

    if target is not None:
        # 2. Cria a pasta só se não existir (nunca recria a existente) e salva nota nova.
        nb_local.ensure_folder(target)
        out = nb_local.note_relpath(target["path"], target["topic"])
        if target.get("created"):
            print(f"\nPasta criada: {target['path']}")
        else:
            print(f"\nPasta existente usada: {target['path']}")

    if out is not None:
        out.parent.mkdir(parents=True, exist_ok=True)
        if out.exists():
            nb.eprint(f"Erro: {out} já existe. A skill nunca sobrescreve nota; escolha outro nome.")
            return 1
        created = dt.date.today().isoformat()
        out.write_text(
            build_note(nb_title, nb_id, question, answer, refs, created, related=hits.get("notes")),
            encoding="utf-8",
        )
        print(f"Nota salva: {out}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except nb.CliError as exc:
        nb.eprint(f"Erro: {exc}")
        raise SystemExit(1) from exc
