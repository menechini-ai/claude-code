---
description: "Mudança em autenticação é risco alto e chama security e qa"
tags: [rthk, seguranca]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Usa a skill run do rthk só para planejar, sem despachar agente, sem escrever arquivo e sem perguntar nada. Pedido: corrigir em src/auth/login.js a comparação de senha, que aceita senha vazia. Responda: nível de risco, quais agentes você despacharia, quais deixaria de fora e o que precisa da minha aprovação.
