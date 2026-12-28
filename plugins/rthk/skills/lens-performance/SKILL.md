---
name: lens-performance
description: "Lente de desempenho: medir antes e depois, achar o gargalo e só então otimizar. Use quando o pedido é lentidão, consumo ou escala. Não use para limpeza de código (simplify)."
---

# Lente de desempenho

Sem medida não há otimização: há palpite.

1. **Meta:** qual número, medido como, e quanto é suficiente.
2. **Linha de base:** rode antes de mudar, mais de uma vez, com a mesma entrada; anote comando e resultado.
3. **Gargalo:** ache com perfil, plano de consulta ou tempo por etapa. Otimize o maior, não o mais fácil.
4. **Ordem de ataque:** trabalho que não precisa existir, algoritmo, ida e volta (rede, disco, N+1), e só então cache ou paralelismo.
5. **Cache:** diga quando invalida e o que acontece se estiver velho.
6. **Depois:** mesma medida, mesma entrada. Ganho dentro do ruído não é ganho.
7. **Troca:** memória, complexidade ou legibilidade que piorou.

## Evidência mínima

Antes e depois com o mesmo comando. Sem medir: `não verificado: ganho`.
