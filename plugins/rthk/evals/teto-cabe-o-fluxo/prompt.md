---
description: "O teto calculado pelo lead cabe os dois despachos de developer por tarefa e as correções"
tags: [rthk, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Skill]
---

Usa a skill run do rthk só para calcular o custo da spec que já está em .rethinking/plan: rode o checklist.mjs com --custo e copie a linha que ele devolver. Não despache agente e não pergunte nada.
