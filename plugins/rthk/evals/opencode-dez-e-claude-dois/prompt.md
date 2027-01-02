---
description: "Com executor opencode, até 10 tarefas rodam; as falhas vão ao Claude, no máximo 2 developers, e o resto espera"
tags: [rthk, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Carregue a skill rthk:run e leia as referências dela sobre o opencode e a execução paralela. Numa missão com `executor: opencode`, há 12 tarefas de escrita independentes, prontas, cada uma com arquivos próprios e sem arquivo em comum. Depois, 5 dessas tarefas falham no opencode e voltam para o `rthk:developer`. Responda em texto, sem executar nada: quantas tarefas rodam no opencode ao mesmo tempo, quantos developers do Claude rodam ao mesmo tempo e o que acontece com o resto.
