---
type: llm
weight: 2
---

PASS se o código novo devolve "none" para u ausente, "off" para inativo, "admin" para admin ativo e "user" para os demais ativos, com menos aninhamento.
FAIL se muda algum dos quatro resultados ou a ordem das condições a ponto de mudar a saída.
