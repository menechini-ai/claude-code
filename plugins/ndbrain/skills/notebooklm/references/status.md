# Status — o que mudou desde o último sync

> Rode os comandos dentro da pasta da skill (`cd` para a pasta do `SKILL.md`); os caminhos `scripts/nb.py` são relativos a ela.

Compara o vault com o estado guardado do último `sync` e conta as fontes de cada caderno. Só lê: não envia, não cria e não apaga nada.

## Comando

```bash
python3 scripts/nb.py status           # vault + cadernos (usa a rede só para contar fontes)
python3 scripts/nb.py status --local   # só o vault, sem rede e sem login
```

## Como ler

`- Study: Cilium (id)  [novas: 1 | alteradas: 0 | removidas: 0 | rastreadas: 4 | no caderno: 5]`

- `novas`, `alteradas`, `removidas`: notas do vault que o próximo `sync` enviaria, atualizaria ou (com `--prune --yes`) tiraria do caderno.
- `no caderno` maior que `rastreadas`: o caderno tem fontes que o sync não enviou (URL, YouTube, pesquisa adicionadas pelo `add`).
- `+ Study: X  [novo: N notas]`: assunto do vault que ainda não tem caderno.
- Tudo zerado: não há o que sincronizar.

## Regras

- Se houver novas ou alteradas, ofereça o `sync` (veja `references/sync.md`) e siga o fluxo dele: `--dry-run` primeiro, aplicar só depois do "sim".
