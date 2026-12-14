---
description: Confere se o plugin rthk está saudável (gitflow, pastas locais, missão, agentes)
allowed-tools: Read, Glob, Bash(git branch --show-current), Bash(git check-ignore:*)
model: haiku
---

Faça um diagnóstico rápido do `rthk` neste projeto. Só leia; não altere nada.

Confira e responda com uma linha por item, "ok" ou "atenção: <motivo>":

1. **Branch:** `git branch --show-current`. Em `main` ou `develop`, o guarda de gitflow bloqueia commit; diga para trabalhar numa `feature/*` saída de `develop`.
2. **`.rethinking/` fora do Git:** `git check-ignore .rethinking/mission.json`. Sem resposta, avise que a pasta precisa entrar no `.gitignore`.
3. **Missão:** `.rethinking/mission.json` existe e é um JSON válido? Se não existir, escreva "nenhuma missão" (não é problema).
4. **Agentes:** os arquivos `architect`, `developer`, `researcher`, `reviewer`, `security` e `tester` existem em `${CLAUDE_PLUGIN_ROOT}/agents/` como `.md`?
5. **Skill:** `${CLAUDE_PLUGIN_ROOT}/skills/run/SKILL.md` existe?
6. **Hook de gitflow:** `${CLAUDE_PLUGIN_ROOT}/scripts/guard.mjs` existe?

Termine com uma linha: "Tudo certo" ou o que corrigir primeiro. Não rode testes nem comandos além dos listados.
