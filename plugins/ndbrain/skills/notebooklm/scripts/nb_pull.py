#!/usr/bin/env python3
"""nb_pull.py — gera um artefato no NotebookLM e baixa para o vault.

Tipos:
  report, mind-map, quiz, flashcards, audio, video, slide-deck, infographic

Uso:
  nb_pull.py "SecondBrain" report inbox/revisao-cilium.md --format study-guide
  nb_pull.py "SecondBrain" mind-map inbox/mapa-cilium.json
  nb_pull.py "SecondBrain" quiz inbox/quiz-cilium.md --output-format markdown
  nb_pull.py "SecondBrain" flashcards inbox/cards-cilium.json
  nb_pull.py "SecondBrain" audio inbox/revisao-cilium.m4a --format deep-dive
  nb_pull.py "SecondBrain" slide-deck inbox/aula-cilium.pdf --format detailed
  nb_pull.py "SecondBrain" slide-deck inbox/aula-cilium.pptx --output-format pptx
  nb_pull.py "SecondBrain" video inbox/video-cilium.mp4
  nb_pull.py "SecondBrain" infographic inbox/infografico-cilium.png
  nb_pull.py "SecondBrain" report inbox/antigo.md --latest   # baixa sem gerar

Regras:
- Gera com --json, espera o artefato exato (artifact wait) e baixa pelo id (-a).
- Nunca sobrescreve arquivo existente sem --force.
- Nome solto (sem pasta) vai para inbox/ do vault.
- Consome cota diária do NotebookLM (grátis: 3 áudios/dia, 10 relatórios/mapas/quizzes/dia).
- `data-table` não é gerado aqui: o NotebookLM removeu a criação de novas tabelas;
  tabelas já existentes podem ser baixadas com `notebooklm download data-table`.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nb_common as nb  # noqa: E402

TYPES = {
    "report": {
        "download": "report",
        "ext": ".md",
        "timeout": 300,
        "formats": ("briefing-doc", "study-guide", "blog-post", "custom"),
        "format_flag": "--format",
        "output_formats": None,
    },
    "mind-map": {
        "download": "mind-map",
        "ext": ".json",
        "timeout": 300,
        "formats": ("interactive", "note-backed"),
        "format_flag": "--kind",
        "output_formats": None,
    },
    "quiz": {
        "download": "quiz",
        "ext": ".json",
        "timeout": 300,
        "formats": None,
        "output_formats": {"json": ".json", "markdown": ".md", "html": ".html"},
        "default_output_format": "json",
        "difficulty": True,
        "quantity": True,
    },
    "flashcards": {
        "download": "flashcards",
        "ext": ".json",
        "timeout": 300,
        "formats": None,
        "output_formats": {"json": ".json", "markdown": ".md", "html": ".html"},
        "default_output_format": "json",
        "difficulty": True,
        "quantity": True,
    },
    "audio": {
        "download": "audio",
        "ext": ".m4a",
        "timeout": 1200,
        "formats": ("deep-dive", "brief", "critique", "debate"),
        "format_flag": "--format",
        "output_formats": None,
        "lengths": ("short", "default", "long"),
    },
    "video": {
        "download": "video",
        "ext": ".mp4",
        "timeout": 1800,
        "formats": ("explainer", "brief", "short"),
        "format_flag": "--format",
        "output_formats": None,
        "styles": (
            "auto", "classic", "whiteboard", "kawaii", "anime",
            "watercolor", "retro-print", "heritage", "paper-craft", "custom",
        ),
        "style_prompt": True,
    },
    "slide-deck": {
        "download": "slide-deck",
        "ext": ".pdf",
        "timeout": 300,
        "formats": ("detailed", "presenter"),
        "format_flag": "--format",
        "output_formats": {"pdf": ".pdf", "pptx": ".pptx"},
        "default_output_format": "pdf",
        "lengths": ("default", "short"),
    },
    "infographic": {
        "download": "infographic",
        "ext": ".png",
        "timeout": 300,
        "formats": None,
        "output_formats": None,
        "styles": (
            "auto", "sketch-note", "professional", "bento-grid", "editorial",
            "instructional", "bricks", "clay", "anime", "kawaii", "scientific",
        ),
        "orientations": ("landscape", "portrait", "square"),
        "details": ("concise", "standard", "detailed"),
    },
}

DIFFICULTIES = ("easy", "medium", "hard")
QUANTITIES = ("fewer", "standard", "more")
LENGTHS = ("short", "default", "long")


def artifact_id_from(payload: object) -> str | None:
    if not isinstance(payload, dict):
        return None
    for key in ("task_id", "artifact_id"):
        if isinstance(payload.get(key), str) and payload[key]:
            return payload[key]
    art = payload.get("artifact")
    if isinstance(art, dict) and art.get("id"):
        return art["id"]
    mm = payload.get("mind_map")
    if isinstance(mm, dict) and mm.get("id"):
        return mm["id"]
    if isinstance(payload.get("note_id"), str):
        return payload["note_id"]
    if isinstance(payload.get("id"), str):
        return payload["id"]
    return None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="nb.py pull",
        description="Gera e baixa um artefato do NotebookLM para o vault.",
        epilog=(
            "Formatos por tipo: report (briefing-doc, study-guide, blog-post, custom); "
            "mind-map (interactive, note-backed); audio (deep-dive, brief, critique, debate); "
            "video (explainer, brief, short); slide-deck (detailed, presenter); "
            "infographic (--style, --orientation, --detail); "
            "quiz/flashcards (--difficulty, --quantity, --output-format)."
        ),
    )
    parser.add_argument("notebook", help='Título ou id do caderno; "-" usa o notebook_padrao do config')
    parser.add_argument("kind", choices=sorted(TYPES), help="Tipo de artefato")
    parser.add_argument("output", help="Arquivo de saída (nome solto vai para inbox/)")
    parser.add_argument("--format", dest="fmt", help="Formato da geração (varia por tipo; veja --help do CLI)")
    parser.add_argument("--description", "-d", help="Instrução/descrição para a geração")
    parser.add_argument("--lang", help="Idioma da geração (ex.: pt-BR; veja `notebooklm language list`)")
    parser.add_argument("--output-format",
                        help="Formato de download: quiz/flashcards (json|markdown|html), slide-deck (pdf|pptx)")
    parser.add_argument("--length", choices=LENGTHS, help="Duração/tamanho (audio, slide-deck)")
    parser.add_argument("--style", help="Estilo visual (video, infographic; veja --help do CLI)")
    parser.add_argument("--style-prompt", help="Prompt de estilo quando --style custom (video)")
    parser.add_argument("--orientation", help="Orientação da infographic: landscape|portrait|square")
    parser.add_argument("--detail", help="Detalhe da infographic: concise|standard|detailed")
    parser.add_argument("--difficulty", choices=DIFFICULTIES, help="Dificuldade (quiz, flashcards)")
    parser.add_argument("--quantity", choices=QUANTITIES, help="Quantidade de itens (quiz, flashcards)")
    parser.add_argument("--latest", action="store_true",
                        help="Baixa o artefato mais recente já existente no caderno, sem gerar de novo")
    parser.add_argument("--timeout", type=int, default=None, help="Segundos de espera do artefato")
    parser.add_argument("--force", action="store_true", help="Permite sobrescrever o arquivo de saída")
    parser.add_argument("--dry-run", action="store_true", help="Só mostra a saída e sai")
    args = parser.parse_args(argv)

    spec = TYPES[args.kind]

    # --- validações de opções por tipo ---
    if args.fmt:
        if spec["formats"] is None:
            if args.kind in ("quiz", "flashcards"):
                nb.eprint(f"{args.kind} não aceita --format; use --output-format para o download.")
            else:
                nb.eprint(f"{args.kind} não aceita --format; use --style, --orientation ou --detail.")
            return 2
        if args.fmt not in spec["formats"]:
            nb.eprint(f"Formato inválido para {args.kind}: {args.fmt}. Use um de: {', '.join(spec['formats'])}")
            return 2
    if args.kind == "video" and args.fmt == "short" and args.style:
        nb.eprint("video --format short não aceita --style.")
        return 2
    if args.style_prompt and not spec.get("style_prompt"):
        nb.eprint("--style-prompt só vale para video.")
        return 2
    if args.style:
        if not spec.get("styles"):
            nb.eprint(f"{args.kind} não aceita --style.")
            return 2
        if args.style not in spec["styles"]:
            nb.eprint(f"Estilo inválido para {args.kind}: {args.style}. Use um de: {', '.join(spec['styles'])}")
            return 2
        if args.kind == "video" and args.style == "custom" and not args.style_prompt:
            nb.eprint("video --style custom exige --style-prompt \"...\".")
            return 2
    if args.length:
        if not spec.get("lengths"):
            nb.eprint(f"{args.kind} não aceita --length.")
            return 2
        if args.length not in spec["lengths"]:
            nb.eprint(f"Tamanho inválido para {args.kind}: {args.length}. Use um de: {', '.join(spec['lengths'])}")
            return 2
    if args.orientation:
        if args.orientation not in spec.get("orientations", ()):
            nb.eprint("--orientation só vale para infographic: landscape, portrait ou square.")
            return 2
    if args.detail:
        if args.detail not in spec.get("details", ()):
            nb.eprint("--detail só vale para infographic: concise, standard ou detailed.")
            return 2
    if args.difficulty:
        if not spec.get("difficulty"):
            nb.eprint("--difficulty só vale para quiz e flashcards.")
            return 2
    if args.quantity:
        if not spec.get("quantity"):
            nb.eprint("--quantity só vale para quiz e flashcards.")
            return 2

    output_formats = spec.get("output_formats")
    if args.output_format:
        if not output_formats or args.output_format not in output_formats:
            allowed = ", ".join(output_formats) if output_formats else "nenhum para este tipo"
            nb.eprint(f"--output-format inválido para {args.kind}: {args.output_format}. Opções: {allowed}.")
            return 2
        out_fmt = args.output_format
    elif output_formats:
        out_fmt = spec.get("default_output_format") or next(iter(output_formats))
    else:
        out_fmt = None

    ext = output_formats[out_fmt] if (output_formats and out_fmt) else spec["ext"]
    out = nb.resolve_vault_output(args.output, args.notebook)
    if out.suffix == "":
        out = out.with_suffix(ext)

    if args.dry_run:
        action = "baixaria o mais recente" if args.latest else f"geraria {args.kind}"
        extras = []
        if args.fmt:
            extras.append(f"format={args.fmt}")
        if out_fmt:
            extras.append(f"output-format={out_fmt}")
        if args.style:
            extras.append(f"style={args.style}")
        if args.length:
            extras.append(f"length={args.length}")
        if args.orientation:
            extras.append(f"orientation={args.orientation}")
        if args.detail:
            extras.append(f"detail={args.detail}")
        suffix = f" ({', '.join(extras)})" if extras else ""
        print(f"[dry-run] {action}{suffix} e salvaria em {out}")
        return 0

    if out.exists() and not args.force:
        nb.eprint(f"Erro: {out} já existe. A skill nunca sobrescreve arquivo; escolha outro nome ou use --force.")
        return 1
    out.parent.mkdir(parents=True, exist_ok=True)

    nb.require_cli()
    ok, payload = nb.auth_check()
    if not ok:
        nb.eprint(nb.auth_help(payload))
        return 2

    notebook = nb.resolve_notebook(args.notebook)
    nb_id = notebook["id"]

    def download_cmd(artifact: str | None, use_latest: bool) -> list[str]:
        base = ["download", spec["download"], str(out), "-n", nb_id]
        if use_latest:
            base += ["--latest"]
        elif artifact:
            base += ["-a", artifact]
        else:
            base += ["--latest"]
        if output_formats and out_fmt:
            base += ["--format", out_fmt]
        if args.force:
            base += ["--force"]
        base += ["--json"]
        return base

    # 0. Só baixar artefato já gerado (não gasta cota)
    if args.latest:
        result = nb.run_cli(download_cmd(None, True), check=False, timeout=600)
        if isinstance(result, dict) and result.get("error"):
            nb.eprint(f"Falha no download: {result.get('message', result)}")
            return 1
        print(f"Salvo em: {out}")
        return 0

    timeout = args.timeout or spec["timeout"]

    # 1. Gerar
    gen: list[str] = ["generate", args.kind]
    if args.kind == "mind-map":
        if args.description:
            gen += ["--instructions", args.description]
        if args.fmt:
            gen += [spec["format_flag"], args.fmt]
        if args.lang:
            gen += ["--language", args.lang]
        gen += ["-n", nb_id, "--json"]
    else:
        if args.description:
            gen.append(args.description)
        gen += ["-n", nb_id, "--json"]
        if args.fmt:
            gen += [spec["format_flag"], args.fmt]
        if args.style:
            gen += ["--style", args.style]
        if args.style_prompt:
            gen += ["--style-prompt", args.style_prompt]
        if args.length:
            gen += ["--length", args.length]
        if args.orientation:
            gen += ["--orientation", args.orientation]
        if args.detail:
            gen += ["--detail", args.detail]
        if args.difficulty:
            gen += ["--difficulty", args.difficulty]
        if args.quantity:
            gen += ["--quantity", args.quantity]
        if args.lang:
            gen += ["--language", args.lang]
    print(f"Gerando {args.kind} em {notebook.get('title', nb_id)}...")
    generated = nb.run_cli(gen, timeout=600)
    sid = artifact_id_from(generated)
    if not sid:
        nb.eprint(f"A geração não devolveu id de artefato: {generated!r}")
        return 1
    print(f"  id do artefato: {sid}")

    # 2. Esperar (mind-map já volta pronto na própria CLI; não precisa de artifact wait)
    if args.kind != "mind-map":
        wait = nb.run_cli(
            ["artifact", "wait", sid, "-n", nb_id, "--timeout", str(timeout), "--json"],
            check=False,
            timeout=timeout + 120,
        )
        if isinstance(wait, dict):
            if wait.get("error"):
                nb.eprint(f"A geração não concluiu: {wait.get('message', wait)} (id {sid})")
                return 1
            status = wait.get("status")
            if status and status not in ("completed", "ready"):
                nb.eprint(f"Artefato terminou com status {status!r} (id {sid}).")
                return 1

    # 3. Baixar o artefato exato (-a); mind-map pega o mais recente (acabou de ser gerado)
    if args.kind == "mind-map":
        dl = download_cmd(None, True)
    else:
        dl = download_cmd(sid, False)
    result = nb.run_cli(dl, check=False, timeout=600)
    if isinstance(result, dict) and result.get("error"):
        nb.eprint(f"Falha no download: {result.get('message', result)}")
        return 1
    print(f"Salvo em: {out}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except nb.CliError as exc:
        nb.eprint(f"Erro: {exc}")
        raise SystemExit(1) from exc
