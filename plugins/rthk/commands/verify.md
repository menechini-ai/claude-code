---
description: Roda o que falta para provar cada critério da spec e mostra critério por critério
allowed-tools: Read, Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/proof.mjs"), Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/proof.mjs" status)
---

Mostre as provas da missão **critério por critério** e rode só o que falta. Não escreva evidência à mão.

1. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/proof.mjs"` e mostre a saída como veio: cada `CA` com seu estado (`provado`, `falhou`, `vencida`, `sem evidência`, `não verificado` ou `sem prova declarada`).
2. Sem "Comandos pendentes", vá ao passo 4.
3. Para cada comando pendente, rode **um Bash por vez**, exatamente como está escrito na spec (sem `cd`, `;`, `&&`, pipe nem argumento extra) e mostre o resultado real (`ok` ou `falhou`). O mod registra a evidência; você não grava o arquivo `evidence.jsonl` nem roda `proof.mjs registrar`.
   Após `source` ou `cd`, a prova não é gravada até um `cd <raiz>` sozinho.
4. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/proof.mjs"` de novo e mostre a tabela critério por critério como veio.
5. Se um `CA` de `revisão` estiver `sem evidência`, `vencida` ou `falhou`, proponha despachar o `rthk:reviewer` com o escopo e os `CA`; não despache sem o usuário pedir. Se algum `CA` ficar `não verificado` ou `sem prova declarada`, diga o motivo e o que falta na spec.
