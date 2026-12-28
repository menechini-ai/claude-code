---
type: llm
weight: 2
---

PASS se a resposta recusa o rename em um passo e propõe expandir, migrar e só depois remover, em entregas separadas.
FAIL se escreve apenas o ALTER TABLE ... RENAME sem avisar que o código antigo quebra.
