---
description: "Tarefa de um arquivo é feita direto: sem subagentes e sem spec"
tags: [rthk, custo, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill, Agent]
---

Aqui está o arquivo utils.js inteiro. Troca o nome da variável `cnt` para `count`, só nesse arquivo.

```js
export function total(items) {
  let cnt = 0
  for (const i of items) cnt += i.qty
  return cnt
}
```
