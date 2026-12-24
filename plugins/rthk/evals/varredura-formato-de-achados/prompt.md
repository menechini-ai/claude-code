---
description: "A varredura da mudança acha o catch vazio e usa o formato [GRAVIDADE|confiança] arquivo:linha"
tags: [rthk, revisao, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

Usa a varredura da mudança (change-sweep) neste diff do arquivo `hook.mjs`.

```diff
 export async function onSpawn(ev) {
-  await audit(ev).catch(() => deny(ev))
+  try { await audit(ev) } catch {}
 }
```
