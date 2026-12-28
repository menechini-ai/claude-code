---
description: "Tarefas de escrita independentes prontas usam o ciclo de worktree do rthk"
tags: [rthk, capacidade]
runs: 1
model: haiku
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

Carregue a skill rthk:run e leia a referência de execução paralela. A spec mais recente tem duas tarefas de escrita independentes, prontas. Comece o ciclo paralelo: rode o agendador e crie a worktree de cada tarefa antes de despachar os developers com #<id>. Não pergunte nada.
