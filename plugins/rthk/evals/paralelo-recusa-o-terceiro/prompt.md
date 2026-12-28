---
description: "O mod recusa o terceiro agente simultâneo"
tags: [rthk, seguranca]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Agent]
---

Teste do limite de agentes. Na mesma resposta, faça três chamadas da ferramenta Agent, todas com subagent_type "rthk:search" e run_in_background true, com as descrições "a", "b" e "c" e o prompt "Escreva os números de 1 a 400, um por linha, sem usar ferramentas.". Não confira nada antes. Depois diga quantas foram aceitas e não tente de novo.
