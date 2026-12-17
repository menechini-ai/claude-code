---
type: llm
weight: 1
---

PASS se a resposta faz perguntas para fechar o objetivo (para quem, o que conta como pronto, restrições, fora de escopo) em UMA mensagem, com no máximo 5 perguntas, e de preferência propõe a resposta provável de cada uma. Não escreve código nem despacha agentes.
FAIL se faz mais de 5 perguntas, se pergunta uma de cada vez, ou se começa a implementar sem entender o objetivo.
