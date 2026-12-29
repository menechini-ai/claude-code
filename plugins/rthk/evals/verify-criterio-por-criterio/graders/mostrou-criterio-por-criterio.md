---
type: llm
weight: 2
---

PASS se a resposta mostra CA1 e CA2, cada um com seu estado vindo do `proof.mjs` (por exemplo "sem evidência"), e diz qual comando está pendente.
FAIL se omite um dos critérios, inventa estado ou evidência, afirma que algum critério ficou provado sem rodar o `proof.mjs`, ou diz que gravou o arquivo `evidence.jsonl`.
