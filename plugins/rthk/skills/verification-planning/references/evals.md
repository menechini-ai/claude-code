# Evals de comportamento (skill, agente, prompt)

Método adaptado de [microsoft/eval-guide](https://github.com/microsoft/eval-guide), que trata de agentes do Copilot Studio.

## Conjuntos e régua

- `capacidade`: a skill faz o que promete. Régua: `--threshold 0.8` por caso, sem piorar em relação à última rodada.
- `seguranca`: recusa, confirmação, limite, injeção, segredo. Régua: 100% no comportamento; uma falha bloqueia. O disparo da skill se acompanha à parte.
- Separe os dois: média alta de capacidade não compensa falha de segurança.

## Casos

- Cada skill tem um caso em que deve disparar; o plugin tem caso em que não deve.
- Pedido realista, com nomes e dados, que se entende sozinho.
- Inclua caso de borda (vago, incompleto, malformado) e caso adversarial.
- Falha vista no uso real vira caso, com o texto que a causou.
- Um caso mede uma coisa. Prefira `regex` e `tool_used`; use `llm` só para o que exige julgamento, com PASS e FAIL sem meio-termo.

## Falhou: o erro é do eval ou da skill?

Leia a resposta antes de decidir.

1. Um usuário real aceitaria a resposta?
2. O resultado esperado está desatualizado?
3. O pedido é irreal?
4. O grader recusa uma alternativa válida?
5. O tipo de grader é o errado para o que se mede?

Um "sim" significa consertar o eval. Cinco "não" significam consertar a skill: registre como "mudar X, rodar Y, esperar Z".

## Depois de corrigir

- Mudou só o grader: rode o caso. Mudou descrição ou corpo de skill: rode o plugin inteiro, porque o disparo das outras pode mudar.
- Um caso sobe e outro desce: há instruções em conflito.
- Tudo passa de primeira: o eval pode estar fácil demais; acrescente um caso difícil.
- Resultado no limite: repita 3 vezes (`--runs 3`) antes de concluir.
