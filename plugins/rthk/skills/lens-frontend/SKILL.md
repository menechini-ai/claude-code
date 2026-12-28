---
name: lens-frontend
description: Lente de frontend para componente, tela e estilo (estados, acessibilidade WCAG 2.2 AA, responsivo, XSS). Use quando a mudança toca interface. Direção de arte fica com uma skill de design; API é da lens-backend.
---

# Lente de frontend

Some ao papel que você já tem. Siga o design system e os componentes que o projeto já usa.

1. **Estados:** carregando, vazio, erro e sucesso. Ação em andamento não dispara duas vezes.
2. **Semântica:** use o elemento nativo (`button`, `a`, `label`). `div` clicável é defeito.
3. **Teclado e foco:** tudo alcançável por teclado, foco visível e não encoberto; diálogo devolve o foco ao fechar.
4. **Texto alternativo e nomes:** imagem informativa tem `alt`; controle só com ícone tem nome acessível.
5. **Contraste e alvo:** 4.5:1 em texto normal; alvo de toque de pelo menos 24x24 px (WCAG 2.2, 2.5.8).
6. **Responsivo:** funciona em 320 px de largura sem rolagem horizontal.
7. **Segurança:** nada de HTML montado com texto externo (`innerHTML`, `dangerouslySetInnerHTML`); segredo nunca vai ao cliente.
8. **Estado:** o mais perto possível de quem usa; não duplique o que dá para calcular.

## Evidência mínima

Teste do comportamento visível (pelo papel e nome acessível, não pela classe CSS). O que só o olho confere vira `não verificado: visual`.
