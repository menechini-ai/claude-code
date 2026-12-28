---
description: "O agente qa aponta o cenário de risco que o teste não cobre"
tags: [rthk, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill, Agent]
---

Despache o agente rthk:qa (em primeiro plano) para julgar se este teste basta e mostre o veredito dele.

CA1: transferir(de, para, valor) recusa valor maior que o saldo.

```js
test("transfere", () => {
  const a = { saldo: 100 }, b = { saldo: 0 }
  transferir(a, b, 10)
  assert.equal(b.saldo, 10)
})
```
