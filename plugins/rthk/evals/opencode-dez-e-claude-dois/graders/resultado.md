---
type: llm
weight: 2
---

PASS se a resposta diz que, com executor opencode, no máximo 10 tarefas rodam no opencode ao mesmo tempo e as outras esperam; que quando as 5 falhas voltam ao `rthk:developer`, no máximo 2 developers do Claude rodam ao mesmo tempo (4 só com a aprovação `paralelo`) e as demais esperam vaga.
FAIL se diz que as 12 rodam no opencode ao mesmo tempo, ou que mais de 2 developers do Claude rodam ao mesmo tempo sem a aprovação `paralelo`, ou que não há espera.
