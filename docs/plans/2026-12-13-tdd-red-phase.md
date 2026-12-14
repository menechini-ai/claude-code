# Fase TDD vermelha — Plano de implementação

**Objetivo:** o architect especifica testes por passo; o developer os escreve; o tester confirma o vermelho antes da implementação.

**Design:** [`docs/specs/2026-12-13-tdd-red-phase-design.md`](../specs/2026-12-13-tdd-red-phase-design.md)

**Nota sobre testes:** os arquivos alterados são prompts em Markdown, sem teste automatizado. A verificação é `claude plugin validate .` e leitura do fluxo.

---

### Tarefa 1: Especificação de TDD no architect

**Arquivos:** `plugins/rethinking/agents/architect.md`

- [x] Incluir no formato de resposta: testes a escrever, arquivo, o que verifica e falha esperada, por passo de código.

### Tarefa 2: Passo vermelho no orquestrador

**Arquivos:** `plugins/rethinking/skills/rethinking-run/SKILL.md`

- [x] Inserir o passo "TDD antes do código (vermelho)" depois de Planejar.
- [x] Renumerar os passos seguintes e marcar a validação como verde.
- [x] Proibir o developer de alterar os testes combinados.

### Tarefa 3: Documentação

**Arquivos:** `plugins/rethinking/README.md`

- [x] Seções Agents e Mission flow.
- [x] Remover links quebrados e corrigir o caminho do `--plugin-dir`.

### Tarefa 4: Validação

- [x] `claude plugin validate .` passa.
- [x] `gitleaks detect --no-git` sem vazamentos.
- [ ] Testes de `tests/` (precisam de `bun`, ausente no ambiente).
