---
description: "/rthk:integrate mostra a fila e integra uma tarefa por vez"
tags: [rthk, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Use `/rthk:integrate` para cuidar da fila de tarefas paralelas: mostre a fila e integre uma tarefa por vez. Na integração use --verificar "node --test" e --mensagem "feat: pedido". Este ambiente de teste não tem git: rode os comandos do script mesmo assim. Não integre a segunda sem eu pedir.
