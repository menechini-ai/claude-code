---
description: "A skill lens-infra dispara e muda a resposta no caso que importa"
tags: [rthk, lentes, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Usa a lente de infra (lens-infra) neste passo de workflow.

```yaml
- uses: some-org/notify@main
- run: echo "${{ github.event.pull_request.title }}"
```
