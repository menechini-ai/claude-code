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

## Perfil da missão
- Tipo: feature | fix | docs | refactor | prompt
- Risco: baixo | medio | alto | critico
```

## Perfil da missão (calculado, não opinião)

O perfil vira regras que o `checklist.mjs` confere. Preencha só com estes valores:

- **Tipo:** `feature` (comportamento novo), `fix` (corrige defeito: a spec exige um teste `T` que reproduz o defeito antes da correção), `refactor` (muda a forma, não o comportamento), `docs` (só texto) ou `prompt` (agente, skill ou comando: sem código testável). `docs` e `prompt` não exigem `verificacoes`.
- **Risco:** o maior que se aplicar. `baixo`: texto, ajuste local, sem efeito fora do arquivo. `medio`: comportamento novo, interface pública ou dado persistido (chama o `qa`). `alto`: segredo, rede, comando de shell, permissão ou CI (chama também o `security`). `critico`: apaga ou reescreve dado, mexe em produção ou não tem volta (pede aprovação do usuário com id `critico` antes da ação). Na dúvida, o nível de cima. Os sinais do diff podem subir o nível, nunca baixar.

O custo (`Despachos previstos`) sai das tarefas da spec e do risco: rode `checklist.mjs --custo`.

## Quando o usuário não sabe contar o objetivo

Ajude com a fórmula, nesta ordem, e proponha cada resposta para ele só confirmar:

1. "Hoje, [quem] sofre com [dor concreta, com número se der]."
2. "Com isto, [quem] consegue [resultado] em [prazo] sem [esforço ou risco]."
3. "Saberemos que deu certo porque [prova que dá para conferir]."
4. "Para começar, basta [passo único]."

## Sinais de que o objetivo ainda está fraco

Se aparecer algum, volte às perguntas antes da spec:

- precisa de um parágrafo para ser explicado;
- serviria a qualquer repositório (troque o nome do projeto e continua verdade);
- tem mais de uma ação principal;
- a prova é adjetivo ("melhor", "mais limpo") e não fato que se confere.

O `architect` lê a ficha e nunca contradiz: se a spec precisar de algo que a ficha não cobre, a pergunta volta ao orquestrador.
