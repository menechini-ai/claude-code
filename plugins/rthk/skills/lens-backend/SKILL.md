---
name: lens-backend
description: Lente de backend para API, serviço e servidor (entrada, autorização, erros, idempotência, contrato). Use quando a mudança cria ou altera endpoint, handler, job ou integração. Não use para interface nem esquema de banco (lens-frontend, lens-data).
---

# Lente de backend

Some ao papel que você já tem; não amplia escopo nem ferramentas. Aplique só o que a mudança toca.

1. **Entrada:** tudo que vem de fora é validado na borda (tipo, tamanho, formato, campos permitidos). Campo extra não é gravado em massa.
2. **Autorização por objeto:** autenticado não é autorizado. Cada acesso por id confere se o recurso é de quem pediu (OWASP API1:2023, BOLA).
3. **Erros:** status coerente, mensagem sem pilha, segredo ou detalhe interno; nada engolido em `catch` vazio.
4. **Repetição:** escrita que o cliente ou a fila pode repetir é idempotente (chave ou restrição única).
5. **Dependência externa:** timeout explícito; retry só em operação idempotente, com limite e espera crescente.
6. **Limites:** lista é paginada; corpo, arquivo e taxa têm teto.
7. **Contrato:** remover ou renomear campo quebra cliente. Se quebrar, diga e não faça calado.
8. **Log:** permite achar a falha e não registra senha, token nem dado pessoal.

## Evidência mínima

Um teste para o caminho feliz, um para entrada inválida e um para acesso a recurso de outro usuário. O que não se aplica, diga em uma linha.
