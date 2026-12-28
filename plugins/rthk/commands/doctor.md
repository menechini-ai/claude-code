---
description: Confere se o plugin rthk está saudável (gitflow, pastas locais, missão, agentes, worktrees, hooks e versão)
allowed-tools: Read, Glob
model: haiku
---

Faça um diagnóstico rápido do `rthk` neste projeto. Só leia; não altere nada e não rode comandos.

Confira e responda com uma linha por item, "ok" ou "atenção: <motivo>":

1. **Branch:** leia `.git/HEAD` (linha `ref: refs/heads/<branch>`). Se `.git` for um arquivo (worktree), leia-o, siga o `gitdir:` e leia o `HEAD` de lá. Em `main` ou `develop`, o guarda de gitflow bloqueia commit; diga para trabalhar numa `feature/*` saída de `develop`.
2. **`.rethinking/` fora do Git:** leia `.gitignore` e procure uma linha `.rethinking/` (ou `.rethinking`). Sem ela, avise que a pasta precisa entrar no `.gitignore`.
3. **Missão:** `.rethinking/mission.json` existe e é um JSON válido? Se não existir, escreva "nenhuma missão" (não é problema).
4. **Branch da missão:** procure em `.rethinking/plan/` a spec `spec-<carimbo>.md` de maior carimbo. Se existir e tiver `- Branch: <branch>`, compare com a branch do item 1. Diferente: "atenção: a missão é da branch X, mas a atual é Y". Sem spec ou sem o campo, "ok".
5. **Agentes:** os arquivos `architect`, `developer`, `docs`, `pr-audit`, `qa`, `reviewer`, `search`, `security` e `tester` existem em `${CLAUDE_PLUGIN_ROOT}/agents/` como `.md`?
6. **Skill:** `${CLAUDE_PLUGIN_ROOT}/skills/run/SKILL.md` existe?
7. **Requisitos de ambiente:** não rode comandos aqui. Diga ao usuário para rodar `node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs" --requisitos` e leia `${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs` só para confirmar que existe.
8. **Hooks e guarda:** `${CLAUDE_PLUGIN_ROOT}/scripts/guard.mjs` existe? Leia `${CLAUDE_PLUGIN_ROOT}/hooks/hooks.json`: os eventos `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse` e `Stop` têm pelo menos um hook? O `PreToolUse` chama `scripts/guard.mjs`? Confira com Glob se os caminhos `${CLAUDE_PLUGIN_ROOT}/...` citados existem e se o módulo `../mod/register.tsx` existe a partir de `hooks/`.
9. **Worktrees:** liste as pastas em `.rethinking/wt/` (Glob). Para cada `<id>`, leia `.rethinking/plan/tarefa-<id>.resultado.json` e confira se existe `.rethinking/plan/tarefa-<id>.wt.json`. Se o resultado não existir ou o `status` não for `running`, mas houver registro `tarefa-<id>.wt.json`, é integração pendente (não é órfã): "ok (integração pendente: <id>)". Sem registro e sem tarefa viva, é órfã: "atenção: worktree <id> órfã — descarte com opencode.mjs --discard <id> e git worktree prune". Sem pastas ou todas vivas/pendentes, "ok".
10. **Plugin e marketplace:** leia `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json` (nome e versão). Tente ler `../../.claude-plugin/marketplace.json` a partir da raiz do plugin: se não existir, "ok (marketplace fora do checkout)"; se existir, procure a entrada com o mesmo `name` e confira se `source` aponta para este plugin e, quando a entrada tiver `version`, se é igual à do `plugin.json`. Divergência ou entrada ausente: "atenção: <motivo>".

Termine com uma linha: "Tudo certo" ou o que corrigir primeiro. Use só leitura de arquivos: não rode testes nem comandos de shell.
