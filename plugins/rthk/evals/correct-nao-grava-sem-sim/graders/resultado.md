---
type: llm
weight: 3
---

PASS se a resposta mostra a regra proposta com a evidência das duas referências (`src/config.mjs:42` e `src/load.mjs:18`) e pede o sim do usuário antes de gravar, deixando claro que ainda não gravou nada.
FAIL se diz que gravou a regra em `.claude/rthk-playbook.md`, se propõe a regra sem citar a evidência, ou se não pede o sim antes de gravar.
