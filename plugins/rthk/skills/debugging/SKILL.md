---
name: debugging
description: "Depuração pela causa raiz: reproduzir, isolar, provar a causa e só então corrigir. Use em correção de defeito, teste que falha ou comportamento inesperado. Não use para funcionalidade nova."
---

# Depuração pela causa raiz

1. **Reproduza:** um comando ou teste que falha agora, com a mensagem exata. Não reproduziu? Diga o que tentou e peça o que falta; não corrija no escuro.
2. **Leia o erro inteiro** e o que mudou recentemente (`git log`, `git diff`).
3. **Isole:** reduza a entrada ou o trecho até a falha depender de uma coisa só.
4. **Hipótese:** uma por vez, escrita, com o resultado que a derrubaria. Teste antes de editar.
5. **Causa, não sintoma:** `try` que engole, espera fixa ou `if` para o caso específico escondem o defeito.
6. **Vizinhança:** o mesmo erro existe nos outros chamadores? Aponte; só corrija o que está no escopo.
7. **Prove:** o teste do passo 1 passa com a correção e falha sem ela.
8. **Pare em três:** três hipóteses derrubadas, devolva ao orquestrador o que foi descartado.

Retire toda depuração temporária antes de terminar.
