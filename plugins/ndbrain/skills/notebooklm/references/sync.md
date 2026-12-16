# Sync — enviar notas do vault para o NotebookLM

> Rode os comandos dentro da pasta da skill (`cd` para a pasta do `SKILL.md`); os caminhos `scripts/nb.py` são relativos a ela.

Espelha notas `.md` do vault Obsidian num caderno do NotebookLM, enviando só o que mudou.

## Comando base

```bash
python3 scripts/nb.py sync - study --create --dry-run
```

Ajuste caderno, pastas e opções conforme o usuário pediu. `-` no caderno usa o `notebook_padrao` do config (`SecondBrain`).

## Um caderno por assunto (`--por-assunto`)

```bash
python3 scripts/nb.py sync --por-assunto --create --dry-run   # study/ e video/
python3 scripts/nb.py sync --por-assunto projects --create --dry-run   # projects só quando o usuário pedir
```

Pasta só com notas é um assunto e vira um caderno. Pasta que contém outras pastas com notas é uma **área**: cada pasta filha vira um caderno `Study: <Área>: <Assunto>` (`study/ai/graphrag/` vira "Study: AI: GraphRAG") e as notas soltas na área vão para `Study: <Área>: Geral`. Siglas mantêm a caixa (AI, MCP, GraphRAG; lista em `DISPLAY_WORDS` de `nb_common.py`). `pull` e `ask --save` com nome solto gravam na pasta do assunto (`study/ai/graphrag/`). Cada subpasta de primeiro nível vira um caderno: `study/cilium/` vira "Study: Cilium", `video/graphrag/` vira "Video: Graphrag", `projects/loja/` vira "Projeto: Loja". Notas soltas na pasta de topo vão para "Study: Geral". As subpastas `queue/`, `sources/` e `articles/` não viram caderno, e `tasks/` nunca sobe. O título tem de ser idêntico: um caderno parecido nunca recebe notas por engano. Mostre o plano com `--dry-run` antes (ele lista todos os cadernos e notas) e só aplique depois do "sim" do usuário.

## Fluxo obrigatório

1. Rode primeiro com `--dry-run` e mostre o resumo (novas, alteradas, removidas, caderno).
2. Só aplique depois de o usuário confirmar, ou se ele já pediu para mandar/aplicar: rode de novo sem `--dry-run`.
3. Informe o resumo final e o nome do caderno.

## Regras e opções

- `--create` cria o caderno se não existir.
- `--prune` remove do caderno o que sumiu do vault; exige `--prune --yes` e só use se o usuário pedir.
- `--exclude PADRAO` exclui arquivos/pastas extras.
- Só `.md` elegíveis; pastas privadas e segredos são bloqueados; acima de 50 fontes o script recusa sem `--force`.
- O script nunca sobrescreve nota local; no NotebookLM, sobe a versão nova e espera ficar pronta antes de apagar a antiga.
