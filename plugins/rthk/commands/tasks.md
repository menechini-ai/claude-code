---
description: Lista as tarefas da missão e o que cada uma contém (agente, estado, dependências, arquivos)
allowed-tools: Read, Glob
model: haiku
---

Liste as tarefas da missão atual do `rthk`. Só leia; não altere nada e não dispare agentes.

1. Leia `.rethinking/mission.json` na pasta do projeto. Se não existir, responda: "Nenhuma missão em andamento. Use /rthk:run <tarefa>." e pare.
2. Mostre o objetivo e uma tabela com as tarefas de `tasks`, na ordem do arquivo:

```
Missão: <goal>  (status: <status>)

#  Estado    Agente      Tarefa                  Depende de
1  done      developer   Escrever os testes      -
2  running   developer   Implementar o guarda    1
3  pending   tester      Rodar a suíte           2 (aguarda)
```

   - Em "Depende de", liste os `id` de `depends`; acrescente "(aguarda)" se alguma dependência ainda não estiver `done`.
   - Sem `depends`, escreva `-`.
3. Se existir `.rethinking/plan/spec-*.md`, leia o mais recente (maior carimbo no nome) e mostre, abaixo da tabela, a seção "Tarefas" dele: cada passo com os arquivos e a dependência. Indique qual spec foi lida.
4. Termine com as decisões pendentes (aprovações sem `decision`): uma linha por aprovação, "a1: <ação>". Se não houver, escreva "Decisões pendentes: nenhuma".

Se o JSON estiver inválido, diga isso e mostre o erro em uma linha; não tente consertar o arquivo.
