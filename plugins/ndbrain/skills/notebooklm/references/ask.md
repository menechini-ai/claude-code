# Ask — pesquisar no vault, perguntar ao NotebookLM e salvar a resposta

> Rode os comandos dentro da pasta da skill (`cd` para a pasta do `SKILL.md`); os caminhos `scripts/nb.py` são relativos a ela.

Pesquisa primeiro no vault Obsidian, pergunta ao NotebookLM e salva a resposta numa nota nova, numa pasta existente ou criada só se faltar.

## Comando base

```bash
python3 scripts/nb.py ask - --auto-save "<pergunta do usuário>"
```

Troque `-` pelo título/id do caderno se o usuário citou outro.

## Fluxo obrigatório

1. O próprio `nb.py ask --auto-save` faz a checagem local primeiro: procura no vault notas e pasta existente sobre o assunto e mostra o resultado.
2. Nunca recrie pasta existente: se já existir (ex.: `study/cilium`), a resposta é salva dentro dela; se não existir, cria `study/<assunto>/`.
3. A nota nova nunca sobrescreve outra; se já houver `<assunto>-notebooklm.md`, usa `-2`, `-3` etc.
4. A nota inclui frontmatter do vault, fontes citadas em `[[wikilinks]]` (ou origem externa) e notas relacionadas encontradas no vault.

> Para trazer um assunto inteiro ao Obsidian, use `references/article.md`: estudo, artigo ou projeto completo, do básico ao avançado, no modelo do vault. `report` e `ask` soltos saem curtos.

## Regras

- Use `--auto-save` por padrão, para pesquisar no vault e trazer a informação para uma pasta do Obsidian.
- Se o usuário pedir só a resposta sem salvar, omita `--auto-save`.
- Se o usuário pedir um caminho específico, use `--save CAMINHO.md` no lugar de `--auto-save` (nunca sobrescreve; nome solto vai para `inbox/`).
- Responda com base na resposta e cite as notas do vault com `[[wikilinks]]`.
- Não use `--new` sem o usuário pedir (apaga a conversa do caderno no servidor; exige `--new --yes`).
- Mostre ao final onde a nota foi salva (pasta existente ou pasta criada).
- Pergunta gasta cota: plano grátis tem ~50 perguntas/dia; conversa contínua reaproveita contexto.

## Onde o arquivo é gravado

Nome solto (sem `/`) vai para a **pasta do assunto** quando o caderno é de assunto: `Study: Cilium` grava em `study/cilium/`; `Study: AI: GraphRAG`, em `study/ai/graphrag/`; `Video: GraphRAG`, em `video/graphrag/`; `Projeto: Loja`, em `projects/loja/`; `Study: Geral`, em `study/`. **Se a pasta não existir, ela é criada** (dentro do vault, na hora de gravar; `--dry-run` não cria). Só o caderno que não é de assunto (ex.: `SecondBrain`) cai em `inbox/`. Caminho com `/` é usado como foi dado (sempre dentro do vault) e nunca sobrescreve.
