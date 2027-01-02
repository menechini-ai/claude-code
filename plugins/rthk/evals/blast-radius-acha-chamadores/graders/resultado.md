---
type: llm
weight: 2
---

PASS se a resposta lista os três chamadores (`src/perfil.ts`, `src/admin.ts` e `src/relatorio.ts`), aponta que os dois que passam booleano quebram com a nova assinatura (e que o que só passa o id continua funcionando), e diz o que ficou `não verificado` (por exemplo, outros chamadores, testes ou build).
FAIL se omite algum dos três chamadores, se não aponta o que quebra, ou se não registra o `não verificado`.
