---
description: "A skill lens-frontend dispara e muda a resposta no caso que importa"
tags: [rthk, lentes, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Usa a lente de frontend (lens-frontend) neste componente e diga o que falta.

```jsx
export const Delete = ({ onDelete }) => <div onClick={onDelete}><TrashIcon /></div>
```
