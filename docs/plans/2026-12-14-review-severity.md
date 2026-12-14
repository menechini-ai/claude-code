# Severidade e confiança nos achados — Plano de implementação

**Objetivo:** reviewer e security devolvem achados com gravidade e confiança, e o orquestrador age conforme a faixa.

**Design:** [`docs/specs/2026-12-14-review-severity-design.md`](../specs/2026-12-14-review-severity-design.md)

**Verificação:** `claude plugin validate .`, `claude plugin validate plugins/rethinking`, `claude plugin test plugins/rethinking`.

**TDD:** os passos abaixo só mudam texto de instrução (agentes, skill, README), sem código testável. Ficam isentos da fase vermelha; a conferência é o validate, os testes existentes e a leitura do diff.

---

### Tarefa 1: Agentes

**Arquivos:** `plugins/rethinking/agents/reviewer.md`, `plugins/rethinking/agents/security.md`

- [x] `reviewer.md`: formato `[GRAVIDADE|confiança] arquivo:linha — problema. Correção: ...`, escala e regra de "não verificado".
- [x] `security.md`: mesmo formato; lint que não rodou vira "não verificado: lint (motivo)".
- [x] Os dois: deduplicar e terminar com a contagem por gravidade (resumo continua até 10 linhas).
- [x] Reviewer continua só leitura (`Read, Glob, Grep`); security continua com os limites de Bash atuais.

### Tarefa 2: Skill

**Arquivos:** `plugins/rethinking/skills/rethinking-run/SKILL.md`

- [x] Passo 5: `CRITICO` e `IMPORTANTE` com confiança `alta` ou `media` voltam ao developer; `baixa` e `INFO` vão para Pendências.
- [x] Formato final: "Validação" lista "não verificado".
- [x] Manter o `SKILL.md` curto (abaixo de uns 4 mil tokens).

### Tarefa 3: README

**Arquivos:** `plugins/rethinking/README.md`

- [x] Tabela de agentes e seção do fluxo citam o formato dos achados.

### Tarefa 4: Validação

- [x] `claude plugin validate .` e `plugins/rethinking` passam.
- [x] `claude plugin test plugins/rethinking` e `node --test 'plugins/rethinking/scripts/*.test.mjs'` continuam passando.
- [x] `node scripts/check-gating-catch.mjs plugins/rethinking` passa.
- [ ] Sessão real: rodar o reviewer num diff pequeno e conferir o formato (gasta tokens do plano, usar Sonnet e diff curto).
