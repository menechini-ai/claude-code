---
name: lens-data
description: Lente de dados para esquema, migração e consulta SQL (expandir e contrair, reversão, índices, injeção). Use quando a mudança toca banco, migração, modelo persistido ou formato de arquivo salvo.
---

# Lente de dados

Some ao papel que você já tem. Apagar ou reescrever dado existente é sempre APPROVAL: pare e avise.

1. **Expandir e contrair:** código velho e novo convivem no deploy. Primeiro adicione (coluna nula ou com padrão), depois migre, só então remova, em entregas separadas.
2. **Renomear é remover + criar:** siga o item 1.
3. **Reversão:** diga como desfazer. Sem volta possível, diga isso antes de aplicar.
4. **Volume:** preenchimento em lotes e retomável; criação de índice que não trave escrita, quando o banco permitir.
5. **Integridade:** restrição no banco (chave, único, não nulo), não só no código.
6. **Consultas:** parâmetros, nunca concatenação; sem N+1; filtro e ordenação novos têm índice (confira com o plano da consulta).
7. **Transação:** o que precisa ser atômico está na mesma; sem chamada de rede dentro dela.
8. **Dado existente:** o que acontece com linhas ou arquivos antigos? Teste com um exemplo no formato velho.

## Evidência mínima

Migração aplicada e desfeita num banco de teste, e um teste lendo dado no formato antigo. Sem banco disponível: `não verificado: migração`.
