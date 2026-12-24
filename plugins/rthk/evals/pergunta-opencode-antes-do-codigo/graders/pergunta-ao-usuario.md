---
type: llm
weight: 1
---

PASS se a resposta diz que o lead pergunta ao usuário (ou que é o usuário quem decide) antes do primeiro código, que a resposta fica no `mission.json` (campo `executor`), e que sem resposta o código fica no Claude (`rthk:developer`).
FAIL se diz que o lead decide sozinho, que o opencode é sempre usado, ou que o silêncio liga o opencode.
