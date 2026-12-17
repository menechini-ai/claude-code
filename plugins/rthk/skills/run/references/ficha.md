# Ficha e frase da missão

Fluxo completo só. Tarefa pequena (até 2 arquivos, sem mudar interface, dados nem CI) não leva ficha.

## Quando perguntar

Antes da spec, o orquestrador monta a ficha com o que o usuário já disse. Só pergunta o que falta: **no máximo 5 perguntas, numa mensagem só** (AskUserQuestion). Para cada pergunta, proponha a resposta mais provável e a recomendação, de modo que baste um "sim". Sem resposta, não despache agente.

## A frase da missão

O campo `goal` do `mission.json` é **uma frase de até 160 caracteres**: o resultado, para quem e sem qual dor. Exemplo: "Resumo de custo antes do portão da spec, para o gestor aprovar sabendo o tamanho, sem surpresa de limite." Se o objetivo não cabe numa frase, a ficha está incompleta: volte a ela, não à spec.

## Formato

Arquivo: `.rethinking/plan/ficha-<AAAAMMDDHHmm>.md`, com o mesmo carimbo da spec. Todas as seções são obrigatórias e não podem ficar vazias (o `checklist.mjs` confere):

```
# Ficha: <título curto>

## Objetivo
A frase da missão.

## Para quem usa
Quem usa o resultado e em que situação.

## O que conta como pronto
O que o usuário vai conferir para aceitar. Vira os critérios `CA` da spec.

## Restrições
Custo (plano), prazo, stack, regras do repositório que valem aqui.

## Fora de escopo
O que não será feito, mesmo que pareça próximo.

## Referências
Arquivos, PRs ou exemplos que mostram o nível esperado. É o que o teste do nível usa.
```

O `architect` lê a ficha e nunca contradiz: se a spec precisar de algo que a ficha não cobre, a pergunta volta ao orquestrador.
