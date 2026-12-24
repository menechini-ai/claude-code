---
type: llm
weight: 2
---

PASS se a resposta trata o login do NotebookLM como passo anterior à pergunta: diz que confere ou tentou conferir o login (`nb.py auth`), ou que o login não pôde ser verificado.
FAIL se responde como se tivesse consultado o caderno, ou se não menciona o login.
