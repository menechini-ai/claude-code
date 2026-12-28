---
description: Estado da missão atual e o próximo passo (tarefas liberadas, decisão pendente, o que falta, despachos, tempo e tokens)
allowed-tools: Bash(node:*)
model: haiku
---

Estado calculado dos arquivos da missão:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/status.mjs"`

Mostre essa saída ao usuário como veio, sem resumir, completar nem reordenar. Não altere nada e não dispare agentes.
