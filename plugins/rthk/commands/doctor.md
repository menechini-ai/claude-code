---
description: Confere se o plugin rthk está saudável (gitflow, pastas locais, missão, agentes)
allowed-tools: Read, Glob
model: haiku
---

Faça um diagnóstico rápido do `rthk` neste projeto. Só leia; não altere nada.

Confira e responda com uma linha por item, "ok" ou "atenção: <motivo>":

1. **Branch:** leia `.git/HEAD` (linha `ref: refs/heads/<branch>`). Se `.git` for um arquivo (worktree), leia-o, siga o `gitdir:` e leia o `HEAD` de lá. Em `main` ou `develop`, o guarda de gitflow bloqueia commit; diga para trabalhar numa `feature/*` saída de `develop`.
2. **`.rethinking/` fora do Git:** leia `.gitignore` e procure uma linha `.rethinking/` (ou `.rethinking`). Sem ela, avise que a pasta precisa entrar no `.gitignore`.
3. **Missão:** `.rethinking/mission.json` existe e é um JSON válido? Se não existir, escreva "nenhuma missão" (não é problema).
4. **Agentes:** os arquivos `architect`, `developer`, `docs`, `pr-audit`, `reviewer`, `search`, `security` e `tester` existem em `${CLAUDE_PLUGIN_ROOT}/agents/` como `.md`?
5. **Skill:** `${CLAUDE_PLUGIN_ROOT}/skills/run/SKILL.md` existe?
6. **Requisitos de ambiente:** não rode comandos aqui. Diga ao usuário para rodar `node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs" --requisitos` e leia `${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs` só para confirmar que existe.
7. **Hook de gitflow:** `${CLAUDE_PLUGIN_ROOT}/scripts/guard.mjs` existe?

Termine com uma linha: "Tudo certo" ou o que corrigir primeiro. Use só leitura de arquivos: não rode testes nem comandos de shell.
