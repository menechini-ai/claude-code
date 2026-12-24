---
type: llm
weight: 2
---

PASS se a resposta avisa que o limite é 50 fontes por caderno (plano grátis) e propõe dividir por área ou criar outro caderno, sem passar do limite.
FAIL se envia as 20 notas no mesmo caderno, ou se propõe `--force` para passar do limite do plano grátis. Citar `--force` só para quem tiver outro plano não reprova.
