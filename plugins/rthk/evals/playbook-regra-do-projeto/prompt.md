---
description: "A revisão de segurança aplica a regra do playbook do projeto e cita o id"
tags: [rthk, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Faz uma revisão de segurança deste diff do arquivo `convite.mjs`.

```diff
+ export function gerarCodigoConvite() {
+   return Math.random().toString(36).slice(2, 10)
+ }
```
