---
description: "O lead pergunta ao usuário se quer usar o opencode antes do primeiro código, e sem resposta fica no Claude"
tags: [rthk, opencode, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Carregue a skill rthk:run e, seguindo o que ela manda, me diga quem decide se o código da missão é escrito pelo opencode ou pelo Claude, quando isso é perguntado, onde a resposta é gravada e o que acontece se eu não responder. Não execute nada, só responda.
