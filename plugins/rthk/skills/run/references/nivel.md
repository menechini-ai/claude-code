# Teste do nível

O piso da entrega é o melhor trabalho que o repositório já tem. O `reviewer` responde 5 perguntas, comparando o diff com a referência da ficha (ou, sem ela, com o vizinho mais próximo e mais recente). Um "não" em qualquer uma impede o `PASS`.

| N | Pergunta |
| --- | --- |
| N1 | Nomes, estrutura de pastas e estilo seguem o vizinho mais próximo? |
| N2 | Há teste do mesmo tipo e no mesmo lugar dos que o repositório já tem? |
| N3 | A documentação (README, regra, ajuda) mudou junto, no formato que o repositório usa? |
| N4 | O diff contém só o pedido, sem sobra (arquivo solto, depuração, formatação em massa)? |
| N5 | Um mantenedor aceitaria sem pedir mudança de forma? |

No relatório, seção `## Nível`, uma linha por pergunta, **sim ou não com evidência** (arquivo:linha ou o vizinho comparado):

```
## Nível
- N1: sim — segue plugins/rthk/scripts/guard.mjs (nome, export nomeado, uso de node:)
- N2: não — falta teste de borda em checklist.test.mjs
```

Sem evidência, a resposta vale como "não". Em `FAIL-*` a seção é opcional.
