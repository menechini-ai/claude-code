---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - ".github/workflows/**"
---

# Testes e CI

- Os testes do mod ficam ao lado do código, em `plugins/<nome>/mod/*.test.ts(x)`, e rodam com `claude plugin test plugins/<nome>`. Isso não exige Bun nem login.
- Os testes importam `describe`, `test`, `expect` e `mock` de `claude-code/testing`.
- Mudança em prompt (agente ou skill) não tem teste automatizado: valide com `claude plugin validate` e descreva a verificação no plano em `docs/plans/`.
- O CI (`.github/workflows/ci.yml`) roda validate, lint e security. Não use chave de API nem segredos do repositório nele: o plano é Pro e a regra é não gerar cobrança.
- Actions ficam fixadas por hash de commit, com a versão em comentário. Novo passo de CI entra no job que já existe (validate, lint ou security) em vez de criar job novo.
