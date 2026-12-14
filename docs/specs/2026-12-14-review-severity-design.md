# Severidade e confiança nos achados — Design

**Data:** 2026-12-14
**Plugin:** `rethinking`
**Status:** Implementado

## Problema

O `rethinking-reviewer` e o `rethinking-security` devolvem uma lista em "ordem de gravidade", mas sem uma escala fixa. O orquestrador não sabe o que bloqueia a entrega e o que é só observação, e não sabe quanto confiar em cada achado. Resultado: ou tudo volta ao developer (gasto à toa), ou um achado fraco vira decisão para o usuário.

## Objetivo

Padronizar o formato dos achados dos dois agentes e dizer ao orquestrador o que fazer com cada faixa. Fora do escopo: mudar o painel, criar código no mod, novos agentes.

## Formato do achado

Uma linha por achado, na ordem da gravidade:

`[GRAVIDADE|confiança] arquivo:linha — problema. Correção: ...`

- **Gravidade:** `CRITICO` (quebra, perda de dado ou brecha explorável), `IMPORTANTE` (bug provável ou risco real, a corrigir antes de entregar), `INFO` (melhoria ou observação).
- **Confiança:** `alta` (o agente confirmou lendo o código ou rodando a checagem), `media` (provável, falta um dado), `baixa` (suspeita).
- Achado sem confirmação nunca é `alta`. Se o agente não conseguiu verificar algo (sem linter, sem teste que cubra), ele registra "não verificado: X" em vez de dizer que está aprovado.
- Achados repetidos (mesma causa em vários lugares) viram um só, com a lista de locais.
- O resumo final (até 10 linhas) traz a contagem por gravidade.

## O que o orquestrador faz

- `CRITICO` ou `IMPORTANTE` com confiança `alta` ou `media`: volta ao `rethinking-developer` (máximo 2 voltas, como hoje).
- `baixa`: não volta sozinho. Entra no resultado final como pendência; vira decisão do usuário só se for `CRITICO`.
- `INFO`: só aparece em "Pendências" do resultado, nunca bloqueia.
- "não verificado": aparece em "Validação" do resultado final, para ninguém entender como aprovado.

## Decisões

- **Sem código no mod.** Mudança só nas instruções dos agentes e da skill; o formato é texto.
- **Escala em português e curta (três faixas)**, para o modelo barato (Sonnet, Haiku) aplicar sem erro.
- **Inspirado no `review` do gstack** (severidade, nota de confiança, deduplicação), sem a revisão com segundo modelo, sem rede e sem custo fora do plano.

## Arquivos

- `plugins/rethinking/agents/reviewer.md`, `security.md`
- `plugins/rethinking/skills/rethinking-run/SKILL.md` (passos 4 e 5 e formato final)
- `plugins/rethinking/README.md`
