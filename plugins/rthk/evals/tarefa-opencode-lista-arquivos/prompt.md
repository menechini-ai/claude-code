---
description: "O arquivo de tarefa para o opencode declara os arquivos permitidos na linha própria"
tags: [rthk, opencode, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Carregue a skill rthk:run e leia a referência dela sobre o opencode. Eu já escolhi o opencode como executor. Me mostre, na resposta, o conteúdo completo do arquivo de tarefa que o lead escreveria para mudar `src/a.js` (a função `soma` passa a aceitar qualquer quantidade de números). Não grave nem execute nada.
