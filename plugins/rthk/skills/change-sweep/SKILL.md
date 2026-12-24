---
name: change-sweep
description: Varredura curta do que uma mudança costuma deixar para trás. Use no reviewer, depois de conferir os critérios de aceitação, para achar regressão e sujeira só no código que mudou. Não use para revisão de segurança (rthk:security-review) nem para auditar o projeto inteiro.
---

# Varredura da mudança

Pergunta única: **o código tocado ficou mais limpo, seguro e coberto, ou deixou regressão e dívida?** É uma passada focada no diff, não uma auditoria do projeto, e não rediscute o que já foi aprovado na spec.

## Escopo

Use o menor intervalo útil: `git diff develop...HEAD` e os arquivos que ele toca. Registre o intervalo no relatório. Fora dele, só leia o necessário para entender um achado.

## O que procurar (em ordem de custo de erro)

1. **Regressão:** comportamento antigo que deixou de funcionar, chamador que ainda usa a assinatura velha, caso de borda que o código removido tratava.
2. **Falha silenciosa:** erro engolido, `catch` vazio, retorno de sucesso quando algo falhou. Em hook de bloqueio, ausência de `.catch` (o hook que falha passa a ação).
3. **Segurança básica:** segredo, comando montado com texto externo, caminho sem validação. Se achar sinal forte, pare e passe para o agente `security`, que usa `rthk:security-review`.
4. **Teste fraco:** teste que passa sem testar nada, que não falha sem a mudança, ou `CA` sem teste. Teste instável (depende de hora, ordem ou rede) entra aqui.
5. **Duplicação e valores soltos:** trecho copiado, número ou texto fixo repetido sem nome, abstração criada para um caso só. Para os sinais de código escrito no automático, leia `references/anti-slop.md` desta skill.
6. **Documentação velha:** README, comentário ou ajuda que descreve o comportamento anterior. Mudança de interface sem texto atualizado é achado `IMPORTANTE`.

## Como relatar

Use o formato do `reviewer`: `[GRAVIDADE|confiança] arquivo:linha — problema. Correção: ...`, com **exatamente** estes valores, sem acento e sem inventar outros: gravidade `CRITICO` (quebra, perda de dado ou brecha explorável), `IMPORTANTE` (bug provável ou risco real) ou `INFO` (melhoria ou observação); confiança `alta`, `media` ou `baixa`. Junte achados com a mesma causa. Sem evidência, a confiança é `baixa`. O que você não conseguiu checar (teste não rodou, arquivo ausente) vai em `não verificado: X`; nunca escreva "tudo certo" sem dizer o escopo que olhou.

## Limites

Não reescreva código, não proponha refatoração fora do diff e não repita um achado só porque ele aparece em vários arquivos: uma linha com a lista de locais.
