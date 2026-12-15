# Search — buscar trechos nas fontes do caderno

> Rode os comandos dentro da pasta da skill (`cd` para a pasta do `SKILL.md`); os caminhos `scripts/nb.py` são relativos a ela.

Busca trechos nas fontes de um caderno do NotebookLM (`source search`), sem síntese.

## Comando

```bash
python3 scripts/nb.py search - "<termos>"
```

Troque `-` pelo título/id do caderno se o usuário citou outro. Opções: `--limit N` (padrão 8), `--json`.

## Regras

- Mostre os trechos encontrados com os `[[wikilinks]]` das notas de origem ou o título/origem da fonte externa.
- Se não houver resultado, diga e sugira outros termos ou perguntar ao caderno (referência `ask.md`).
