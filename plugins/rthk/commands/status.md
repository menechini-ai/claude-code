---
description: Resumo curto da missão atual (objetivo, status, tarefas por estado, decisão pendente)
allowed-tools: Read, Glob
model: haiku
---

Mostre o estado da missão atual do `rthk`. Só leia; não altere nada e não dispare agentes.

1. Leia `.rethinking/mission.json` na pasta do projeto. Se não existir, responda: "Nenhuma missão em andamento. Use /rthk:run <tarefa>." e pare.
2. Responda neste formato, em português, sem enfeite:

```
Missão: <goal>
Status: <status>
Tarefas: <n> done, <n> running, <n> pending, <n> blocked
Decisão pendente: <ação da primeira aprovação sem "decision">  (ou "nenhuma")
Resultado: <result>
```

A linha "Resultado" só entra quando `result` existir e não for vazio; sem ele, omita a linha inteira (não escreva "nenhum").

3. Se `.rethinking/plan/` tiver arquivos, acrescente uma linha: "Plano: <arquivo mais recente>".
4. Termine com uma dica: `/rthk:tasks` para o detalhe das tarefas, `/rthk` para o painel ao vivo.

Se o JSON estiver inválido, diga isso e mostre o erro em uma linha; não tente consertar o arquivo.
