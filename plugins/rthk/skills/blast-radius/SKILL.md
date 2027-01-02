---
name: blast-radius
description: Carregue SEMPRE antes de medir o alcance de uma mudança, mesmo com o trecho colado na conversa (ex. "qual o alcance de mudar X", "o que quebra se eu mudar X"). Use para assinatura, contrato, formato, configuração ou comportamento compartilhado. Não use para revisão de segurança (rthk:security-review), varredura do diff (rthk:change-sweep) nem para editar arquivos.
---

# Alcance da mudança

Mede o que a mudança atinge antes de entregar. Leitura apenas: **não altera arquivos**. Não substitui `rthk:change-sweep` nem a revisão do diff.

## Passos

1. **Escopo:** delimite a mudança com `git diff` contra `develop` mais o que ainda não foi commitado, ou a mudança descrita pelo pedido. Anote o escopo no relatório.
2. **O que mudou:** liste símbolos, contratos e formatos alterados (assinatura, retorno, evento, API, arquivo de configuração, formato salvo).
3. **Quem depende:** procure chamadores, importadores, configuração, hooks, CI, documentação e dados salvos que usam o item alterado. Busque no código por nome e por referência indireta.
4. **Classifique cada achado:** diga se quebra agora, se precisa acompanhar, ou se só é afetado de leve.

## Saída

Uma linha por consumidor afetado:

`afetado | como | evidência arquivo:linha | teste que cobre`

Junte o risco em uma frase e feche com `não verificado: X` para o que você não conseguiu checar (teste que não rodou, arquivo ausente). Sem evidência `arquivo:linha`, marque a confiança como baixa.

## Limites

Não edite código, teste, configuração ou documentação. Não rode comando que altere o repositório. Uma lista curta com evidência vale mais que uma lista longa sem.
