---
description: Relatório da missão (agentes, duração, tokens por modelo, recusas, aprovações e por que cada agente entrou)
allowed-tools: Bash
---

Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/report.mjs" $ARGUMENTS` e mostre a saída como veio, sem resumir nem interpretar. `--todas` lista uma linha por missão. Se o script disser que não há histórico, diga isso e pare.
