---
name: verification-planning
description: Plano de evidência para mudança não trivial. Use antes de implementar (architect, ao escrever a spec) e antes de validar (tester), para decidir como cada critério de aceitação será provado, com custo proporcional ao risco, e quando pedirem um plano de evidência, de verificação ou de eval. Não use para tarefa trivial nem para rodar os testes já definidos.
---

# Plano de evidência

Evidência é o que mostra que uma afirmação sobre a mudança é verdadeira ou falsa. Planeje a evidência antes de codificar; "rodar os testes" sozinho não é plano.

Na missão do rthk, cada `CA` (critério de aceitação) da spec precisa de um caminho de evidência. Sem ele, o `CA` fica `não verificado`.

## 1. Enuncie a afirmação

Para cada `CA`, escreva em uma frase:
- o que deve passar a ser verdade;
- o que deve continuar verdade (regressão);
- onde a mudança cruza uma fronteira (arquivo, processo, rede, dado salvo);
- qual falha seria a mais cara.

## 2. Escolha o caminho de evidência

Gere pelo menos duas alternativas e escolha a mais barata que ainda convença. Da mais forte para a mais fraca:

1. Teste automatizado que falha antes e passa depois (fase vermelha e verde).
2. Comando que mostra o efeito real (saída, código de saída, arquivo gerado).
3. Leitura do código com referência `arquivo:linha`.
4. Inferência por analogia: só como último recurso e sempre marcada `não verificado`.

Registre a alternativa descartada e a razão em uma linha.

## 3. Orçamento de verificação

- Uma afirmação, um dono: o `tester` comprova, ou o `reviewer`, nunca os dois pela mesma evidência.
- Reaproveite evidência só se o código, a entrada e o ambiente dela não mudaram.
- Repita ou amplie a checagem só quando uma condição declarada justificar (por exemplo, o passo anterior mexeu no mesmo arquivo).
- As checagens obrigatórias do repositório continuam valendo (`claude plugin validate`, testes, gitleaks).

## 4. Quando o sistema não deixa provar

Se o efeito não é observável (sem saída, sem estado a inspecionar), proponha o menor recurso que o torne observável: um comando de leitura, uma saída de depuração temporária, um dado de teste fixo. Diga se é temporário ou fica. Não crie recurso de produto só para testar.

## Quando a mudança é comportamento de modelo

Prompt, skill, agente ou ferramenta oferecida a modelo não se prova com teste de código: leia `references/evals.md` desta skill.

## 5. Saída

Devolva, por `CA`, uma linha:

`CA<n> | afirmação | evidência (teste, comando ou leitura) | limite do que ela prova`

Termine com a lista `não verificado` do que o plano não consegue provar e por quê.
