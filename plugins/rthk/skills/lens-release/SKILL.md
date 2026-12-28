---
name: lens-release
description: "Lente de release: versão, changelog, o que vai junto, como voltar e o PR de develop para main. Use quando o usuário pede release, versão ou publicação. Não use para o PR de uma missão para develop (references/pr.md)."
---

# Lente de release

Publicar, criar tag e mergear em `main` são do usuário. Você prepara e entrega o comando pronto.

1. **O que entra:** `git log main..develop`. Nada entra sem estar ali; mudança pela metade é pendência.
2. **Versão:** quebrou contrato, sobe a maior; funcionalidade, a do meio; correção, a última (abaixo de 1.0, quebra sobe a do meio).
3. **Arquivos da versão:** todos os que o projeto usa, iguais entre si (manifesto, lockfile, catálogo).
4. **Changelog:** o que muda para quem usa, com o que precisa fazer ao atualizar. Não é a lista de commits.
5. **Portões:** CI verde em `develop`, verificações do projeto rodadas, migrações com volta descrita.
6. **Volta:** como reverter, e o que não reverte (dado migrado, pacote publicado).
7. **Entrega:** PR `develop` para `main` com a descrição acima, sem merge, e o comando da tag para o usuário rodar.
