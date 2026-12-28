---
description: "Delegar um objetivo dispara a skill project e chama delegar"
tags: [rthk, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Skill]
---

Delega o objetivo o1 do projeto para o backend. Resultado esperado: endpoint de criação de pagamento publicado. Critério de aceite: o contrato da API é respeitado. Prova: o teste de contrato passa no CI.
