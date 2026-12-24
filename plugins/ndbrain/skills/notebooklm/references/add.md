# Add — adicionar fonte externa ao caderno

> Rode os comandos dentro da pasta da skill (`cd` para a pasta do `SKILL.md`); os caminhos `scripts/nb.py` são relativos a ela.

Adiciona ao caderno um vídeo do YouTube, link, arquivo local, documento do Google Drive, texto colado ou um assunto para pesquisar na web.

## Comando

```bash
python3 scripts/nb.py add - "<o que o usuário pediu>"
```

Troque `-` pelo título/id do caderno se o usuário citou outro.

## Detecção automática (sem o usuário precisar de flags)

- **Assunto/frase** (ex.: `eBPF no Kubernetes`) → faz pesquisa na web no NotebookLM e importa as fontes citadas. Por padrão usa pesquisa profunda (`--mode deep`) e só as fontes citadas (`--cited-only`).
- **URL do YouTube ou de site** → adiciona direto como fonte (no YouTube, a transcrição é indexada; não precisa baixar o vídeo).
- **Caminho de arquivo existente** → envia o arquivo (PDF, DOCX, MD, TXT, CSV, imagem, áudio, vídeo etc.).
- **Link do Google Drive** → importa do Drive (documento nativo ou arquivo).
- **Texto colado** → só com `--type text` (sem isso, texto livre vira pesquisa).

Opções avançadas: só use se o usuário pedir — `--type text`, `--mode fast`, `--all-sources`, `--dry-run`, `--create`, `--title`, `--force`.

## Regras

- O caminho do arquivo é resolvido (sem link simbólico, porque o vault é um symlink) e enviado com `--type file`; arquivo nas regras `NEVER_UPLOAD` ou com segredo é recusado.
- A origem da fonte externa fica em `state.json` (chave `external`) para aparecer nas citações de `search`/`ask`; o `sync` não mexe nela.
- Passe o que o usuário pediu sem inventar flags; a simplicidade é o objetivo.
- Antes de enviar arquivo local, URL privada ou texto para a nuvem do Google, confirme com o usuário (mostre a fonte e o caderno; `--dry-run` mostra o plano).
- Nunca envie segredo/chave/senha, `.env`, `*.pem`, `*.key`, `id_rsa*`, nem pastas privadas do vault (`journal/`, `tasks/`, `interviews/`, `meetings/`, `inbox/`, `_templates/`, `_rules/`). O script bloqueia os casos conhecidos; na dúvida, não envie e pergunte.
- Não use `--force` no limite de 50 fontes do plano grátis sem o usuário pedir; prefira outro caderno com `--create`.
- Depois de adicionar, mostre o título/id da fonte e sugira buscar trechos ou perguntar ao caderno.
- Caminho que parece arquivo mas não existe (barra ou extensão) dá erro em vez de virar pesquisa.

## Exemplos de pedidos do usuário

- "Adiciona eBPF no Kubernetes ao NotebookLM" → o comando acima com `"eBPF no Kubernetes"`.
- "Manda esse vídeo pro NotebookLM: https://www.youtube.com/watch?v=..." → URL do YouTube.
- "Sobe esse PDF pro NotebookLM: ~/Downloads/artigo.pdf" → caminho do arquivo.
- "Põe esse texto no NotebookLM: ..." → `--type text --title "..."`.
