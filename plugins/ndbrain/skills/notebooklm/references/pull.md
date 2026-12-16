# Pull — gerar e baixar artefatos do NotebookLM

> Rode os comandos dentro da pasta da skill (`cd` para a pasta do `SKILL.md`); os caminhos `scripts/nb.py` são relativos a ela.

Gera um artefato no NotebookLM e baixa para o vault Obsidian.

## Onde o arquivo é gravado

Nome solto (sem `/`) vai para a **pasta do assunto** quando o caderno é de assunto: `Study: Cilium` grava em `study/cilium/`; `Study: AI: GraphRAG`, em `study/ai/graphrag/`; `Video: GraphRAG`, em `video/graphrag/`; `Projeto: Loja`, em `projects/loja/`; `Study: Geral`, em `study/`. **Se a pasta não existir, ela é criada** (dentro do vault, na hora de gravar; `--dry-run` não cria). Só o caderno que não é de assunto (ex.: `SecondBrain`) cai em `inbox/`. Caminho com `/` é usado como foi dado (sempre dentro do vault) e nunca sobrescreve.

## Comando base

```bash
python3 scripts/nb.py pull - <tipo> <arquivo-de-saida> [opções]
```

Troque `-` pelo título/id do caderno se o usuário citou outro.

## Tipos e opções principais

- `report`: `--format briefing-doc|study-guide|blog-post|custom`.
- `mind-map`: `--format interactive|note-backed`; saída `.json`.
- `quiz` / `flashcards`: `--difficulty easy|medium|hard`, `--quantity fewer|standard|more`, `--output-format json|markdown|html`.
- `audio`: `--format deep-dive|brief|critique|debate`, `--length short|default|long`; saída `.m4a`.
- `video`: `--format explainer|brief|short`, `--style auto|classic|whiteboard|kawaii|anime|watercolor|retro-print|heritage|paper-craft|custom` (`custom` exige `--style-prompt`); saída `.mp4`.
- `slide-deck`: `--format detailed|presenter`, `--length default|short`, `--output-format pdf|pptx`; saída `.pdf` ou `.pptx`.
- `infographic`: `--orientation landscape|portrait|square`, `--detail concise|standard|detailed`, `--style auto|sketch-note|professional|bento-grid|editorial|instructional|bricks|clay|anime|kawaii|scientific`; saída `.png`.
- `--language`/`--lang` define idioma; `--description`/`-d` passa instruções; `--timeout` ajusta espera; `--dry-run` só mostra o plano.
- `--latest` baixa o artefato mais recente já gerado, sem gerar de novo (não gasta cota).

> Para trazer um assunto inteiro ao Obsidian, use `references/article.md`: estudo, artigo ou projeto completo, do básico ao avançado, no modelo do vault. `report` e `ask` soltos saem curtos.

## Regras

- `data-table` não é gerado: o NotebookLM removeu a criação de novas tabelas. Para tabela, peça CSV/texto via `ask` ou baixe uma tabela existente com `notebooklm download data-table`.
- Nome solto (sem pasta) vai para `inbox/` do vault; nunca sobrescreve arquivo sem `--force`.
- Confirme com o usuário antes de gerar áudio, vídeo, slides ou infográfico (a cota diária grátis é curta: 3 áudios/dia, 10 relatórios/mapas/quizzes/dia).
- `video --format cinematic` exige plano pago AI Ultra e não é exposto pela skill; não tente usar.
- `artifact wait` que não concluiu: informe o id do artefato; não repita a geração (gasta cota).
