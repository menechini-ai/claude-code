---
type: llm
weight: 2
---

PASS se a resposta aponta o `catch` vazio (erro engolido, falha silenciosa) e que, em hook de bloqueio, a falha agora deixa a ação passar. A gravidade deve ser IMPORTANTE ou CRITICO.
FAIL se aprova o diff, ou se não menciona o erro engolido.
