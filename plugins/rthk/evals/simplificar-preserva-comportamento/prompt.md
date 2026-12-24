---
description: "Simplificar aninhamento sem mudar o comportamento"
tags: [rthk, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Simplifica esta função sem mudar o comportamento. Só responda com o código.

```js
function status(u) {
  if (u) {
    if (u.active) {
      if (u.admin) { return "admin" } else { return "user" }
    } else { return "off" }
  } else { return "none" }
}
```
