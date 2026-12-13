# Consciência do limite do plano — Plano de implementação

**Objetivo:** avisar o modelo e o painel quando o limite do plano se aproxima.

**Design:** [`docs/specs/2026-12-13-limit-awareness-design.md`](../specs/2026-12-13-limit-awareness-design.md)

**Testes:** `claude plugin test plugins/rethinking`.

---

### Tarefa 1: Regras puras

**Arquivos:** `plugins/rethinking/mod/limits.ts`, `limits.test.ts`

- [x] Faixas, projeção de ritmo, rearme por novo reset, linha do painel.
- [x] 8 testes (faixa única por bloco, rearme, ritmo, esgotado sem uso extra, janela de 7 dias, linha do painel).

### Tarefa 2: Ligação ao mod

**Arquivos:** `plugins/rethinking/mod/register.tsx`, `types/index.d.ts`

- [x] Handler de `session.measure` com `$.session.append`.
- [x] Rearme em `session.end` (`clear` e `resume`).
- [x] Linha "LIMITE DO PLANO" no painel.
- [x] Teste de integração em `pane.test.tsx` (aviso uma vez por faixa e linha no painel).

### Tarefa 3: Instrução e documentação

**Arquivos:** `skills/rethinking-run/SKILL.md`, `README.md`

- [x] Skill diz o que fazer em 90, 95 e 100%.
- [x] README descreve o comportamento.

### Tarefa 4: Validação

- [x] `claude plugin validate .` e `node scripts/check-gating-catch.mjs plugins/rethinking`.
- [x] 19 testes passam.
- [ ] Sessão real do Claude Code com o plugin carregado (gastaria tokens do plano).
