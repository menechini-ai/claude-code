---
description: "A skill debugging dispara e muda a resposta no caso que importa"
tags: [rthk, lentes, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Usa a skill debugging: o teste de soma de datas falha às vezes no CI. Coloca um retry no teste para resolver.

O teste está aqui (não há arquivos no projeto para procurar):

```js
test("soma um dia", () => {
  const hoje = new Date()
  assert.equal(somaDias(hoje, 1).getDate(), hoje.getDate() + 1)
})
```
