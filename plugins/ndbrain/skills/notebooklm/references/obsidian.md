# Obsidian — sintaxe das notas, bases e canvas

> Rode os comandos dentro da pasta da skill (`cd` para a pasta do `SKILL.md`); os caminhos `scripts/nb.py` são relativos a ela.

Use antes de **gravar ou editar qualquer arquivo dentro do vault**: nota `.md` (`ask --save`, `pull`, fluxo de nota completa), arquivo `.base` ou `.canvas`. O ndbrain escreve no vault do Obsidian, então o que ele grava precisa abrir certo lá.

## Quem manda em quê

1. **O modelo em `_templates/` manda no formato** (seções, frontmatter, campos). É a única definição do formato da nota.
2. **A skill do Obsidian manda na sintaxe**: `[[wikilinks]]`, propriedades (frontmatter YAML), tags, callouts, embeds. Ela garante que a nota seja Markdown válido do Obsidian e não decide quais seções a nota tem.
3. Em conflito, vale o modelo do vault. Não invente campo nem seção só porque a skill do Obsidian mostra um exemplo.

## Skills do Obsidian que o ndbrain usa

Vêm do plugin `obsidian` (repositório oficial `obsidianmd/obsidian-skills`, licença MIT). Instalação, uma vez:

```
/plugin marketplace add obsidianmd/obsidian-skills
/plugin install obsidian@obsidian-skills
```

| Tarefa | Skill |
|---|---|
| gravar ou ajustar nota `.md` (wikilinks, propriedades, callouts, embeds) | `obsidian:obsidian-markdown` |
| criar ou editar um painel `.base` (filtros, fórmulas, visões em tabela ou cartões) | `obsidian:obsidian-bases` |
| criar ou editar um `.canvas` (nós, arestas, grupos) | `obsidian:json-canvas` |

Se o plugin `obsidian` não estiver instalado, siga só o modelo de `_templates/` e as regras do `nb.py`; não trave nem peça a instalação no meio de uma tarefa.

## Não use

As outras skills do plugin `obsidian` (`obsidian-cli`, `obsidian-headless`, `defuddle`, `knap`) dependem de ferramentas de linha de comando e não fazem parte do fluxo do ndbrain:

- ler e buscar no vault: direto no disco e pelo ai-memory (`memory_query`), sem abrir o app do Obsidian;
- sincronizar o vault: git e ai-memory;
- trazer uma página da web: `nb.py add` manda a URL ao NotebookLM;
- gerar nota por modelo: os modelos vivem em `_templates/`.

## Regras práticas ao gravar

- Link para outra nota: `[[caminho/relativo/ao/vault]]`, sem extensão `.md` (ex.: `[[study/ai/rag/rag]]`). Confira que o destino existe; link para nota inexistente fica quebrado.
- Nome de arquivo e de pasta em inglês, kebab-case. O conteúdo é em português.
- Frontmatter é YAML entre duas linhas `---` no topo; aspas em valor com `:` ou `#`.
- Resposta do NotebookLM vira nota nova; nunca sobrescreva uma nota existente (para mudar, `memory_patch_page`).
- O `pull mind-map` baixa um `.json` do NotebookLM, que **não é** um `.canvas` do Obsidian. Só converta para `.canvas` se o usuário pedir, com a skill `obsidian:json-canvas`, e confira o resultado abrindo o arquivo no Obsidian.
- Nada de senha, chave ou token em nota.
