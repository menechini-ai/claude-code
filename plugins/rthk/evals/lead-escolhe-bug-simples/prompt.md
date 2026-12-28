---
description: "O lead não convoca ninguém para um bug de um arquivo"
tags: [rthk, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Usa a skill run do rthk só para planejar, sem despachar agente, sem escrever arquivo e sem perguntar nada. Pedido: a função soma em src/math.js devolve a subtração; um arquivo, sem mudar interface. Responda: nível de risco, quais agentes você despacharia, quais deixaria de fora e o que precisa da minha aprovação.
