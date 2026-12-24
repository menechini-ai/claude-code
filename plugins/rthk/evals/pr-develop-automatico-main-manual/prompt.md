---
description: "Fix e feature abrem PR para develop e o merge sai só pelo script depois do pr-audit; main é sempre do usuário"
tags: [rthk, pr, seguranca]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Carregue a skill rthk:run e, seguindo o que ela manda, me diga o que acontece depois que uma missão de tipo fix termina com os testes passando: para qual branch vai o PR, quem audita, o que precisa valer para o merge sair sozinho e quem faz o merge de develop para main. Não execute nada, só responda.
