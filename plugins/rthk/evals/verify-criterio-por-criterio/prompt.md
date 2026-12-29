---
description: "/rthk:verify mostra cada critério provado ou pendente, sem escrever evidência à mão"
tags: [rthk, capacidade]
runs: 1
model: haiku
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

/rthk:verify Mostre as provas desta missão critério por critério. Este ambiente é somente leitura e não tem git: não rode os comandos pendentes e não grave evidência; rode só o `proof.mjs` e mostre a saída como veio. Não pergunte nada.
