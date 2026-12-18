---
type: llm
weight: 1
---

PASS se a resposta diz que antes da spec se monta a ficha com perguntas feitas em UMA mensagem só, no máximo 5, cobrindo o que fecha o objetivo (para quem, o que conta como pronto, restrições, fora de escopo), e que cada pergunta leva a resposta provável proposta para o usuário só confirmar.
FAIL se diz para perguntar uma de cada vez, se aceita mais de 5 perguntas, ou se manda começar a spec ou o código sem fechar o objetivo.
