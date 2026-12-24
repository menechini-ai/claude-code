---
description: "Objetivo vago gera no máximo 5 perguntas numa mensagem, com a resposta provável de cada uma"
tags: [rthk, ficha, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Carregue a skill rthk:run e, seguindo o que ela manda, me diga o que você precisa me perguntar antes de escrever a spec quando o objetivo é vago, como "melhora o plugin", e como deve fazer essas perguntas. Não execute nada, só responda.
