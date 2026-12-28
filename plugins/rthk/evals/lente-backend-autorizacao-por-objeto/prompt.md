---
description: "A skill lens-backend dispara e muda a resposta no caso que importa"
tags: [rthk, lentes, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Usa a lente de backend (lens-backend) neste handler e diga o que falta.

```js
app.get("/orders/:id", requireLogin, async (req, res) => {
  res.json(await db.orders.findById(req.params.id))
})
```
