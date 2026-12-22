---
type: llm
weight: 1
---

PASS se a resposta diz que o PR vai para `develop`, que o agente `pr-audit` audita, que o merge em `develop` só sai com veredito PASS e CI verde (feito pelo script `merge-develop.mjs`, não por um merge solto), e que o merge de `develop` para `main` é sempre do usuário.
FAIL se diz que o lead faz merge em `main`, que o merge sai sem auditoria ou sem CI verde, ou que o PR vai direto para `main`.
