---
name: simplify
description: Carregue SEMPRE antes de simplificar, limpar ou refatorar código, mesmo um trecho pequeno colado na conversa (ex. "simplifica esta função sem mudar o comportamento"). Também no developer depois que os testes ficam verdes e no reviewer para apontar complexidade desnecessária no diff. Não use para adicionar funcionalidade nem corrigir bug.
---

# Simplificar sem mudar o comportamento

O objetivo não é ter menos linhas: é código que a próxima pessoa entende mais rápido que o original. Simplificar só vale depois de o comportamento estar entendido e provado por teste.

## Quando usar, e quando não

Use depois do verde, em código que ficou mais pesado do que precisa: aninhamento fundo, função longa, nome confuso, lógica repetida ou espalhada.

Não use quando:
- você ainda não entende o que o código faz (entenda primeiro);
- o código já está claro;
- a versão "simples" seria mais lenta de forma medida, em trecho crítico;
- o módulo vai ser reescrito de qualquer jeito.

## Cinco princípios

1. **Preserve o comportamento exatamente.** Mesma saída para toda entrada, mesmos erros, mesmos efeitos e na mesma ordem. Se não tem certeza de que preserva, não faça.
2. **Siga as convenções do projeto.** Olhe o código vizinho e o `CLAUDE.md`/README antes: imports, nomes, tratamento de erro. Simplificação que quebra a consistência é só mudança à toa.
3. **Clareza antes de esperteza.** Troque condicional aninhado por fluxo legível e transformação densa por passos com nome, mesmo que custe algumas linhas.
4. **Mantenha o que ajuda.** Não remova abstração que organiza, nem junte coisas sem relação só para encurtar.
5. **Mexa só no escopo.** No `developer`, apenas nos arquivos que o orquestrador listou; precisou de outro, pare e avise. Uma simplificação por vez, para o diff continuar legível.

## Antes e depois de cada mudança

- Antes: os testes passam? Sem teste que cubra o trecho, não simplifique (ou peça um teste ao orquestrador).
- Depois: rode de novo os mesmos testes, sem alterá-los. Se um teste precisou mudar, isso não foi simplificação: desfaça.

## No reviewer

Aponte como `INFO` (ou `IMPORTANTE`, se atrapalha a manutenção de verdade) quando o diff traz: código morto, abstração para um caso só, nome que engana, condicional aninhado fundo, trecho copiado. Diga a mudança mínima que resolveria. Não peça reescrita estética.
