---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - ".github/workflows/**"
---

# Testes e CI

- Os testes do mod ficam ao lado do código, em `plugins/<nome>/mod/*.test.ts(x)`, e rodam com `claude plugin test plugins/<nome>`. Isso não exige Bun nem login.
- Os testes importam `describe`, `test`, `expect` e `mock` de `claude-code/testing`.
- Mudança em prompt (agente ou skill) não tem teste automatizado: valide com `claude plugin validate` e descreva a verificação na descrição do PR.
- O CI (`.github/workflows/ci.yml`) roda validate, lint e security. Não use chave de API nem segredos do repositório nele: o plano é Pro e a regra é não gerar cobrança.
- Actions ficam fixadas por hash de commit, com a versão em comentário. Novo passo de CI entra no job que já existe (validate, lint ou security) em vez de criar job novo.

- Toda skill precisa de um caso em que deve disparar, o plugin de um em que não deve, e cada caso leva a tag `capacidade` ou `seguranca` (o `check-evals.mjs` cobra). A régua de `seguranca` se lê com `node scripts/eval-gate.mjs <aggregate-result.json>`. Método de triagem: `plugins/rthk/skills/verification-planning/references/evals.md`.
- Evals de plugin (`plugins/<nome>/evals/`, `claude plugin eval`) gastam o limite do plano: rode à mão, com `--ablation none --no-publish`, e nunca no CI. O CI só confere a estrutura dos casos (`node scripts/check-evals.mjs`, sem modelo). Casos novos nascem com `runs: 1` e `model: haiku`; só os ajuste com motivo.