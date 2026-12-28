---
description: Mostra a fila de tarefas paralelas e integra uma por vez (com verificação e commit local)
---

Mostre a fila e integre **uma tarefa por vez**. Nada de `git push`; nunca integre em `main`, `develop` ou `master`.

1. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/integrate.mjs" fila` e mostre a fila como veio.
2. Sem tarefas pendentes, diga que a fila está vazia e pare.
3. Escolha uma tarefa: o id em `$ARGUMENTS`, se houver, ou a primeira da fila. Se faltar `--verificar "<cmd>"` ou `--mensagem "<m>"` em `$ARGUMENTS`, pergunte ao usuário antes de rodar.
4. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/integrate.mjs" integrar <id> --verificar "<cmd>" --mensagem "<m>"` com `timeout: 600000` no Bash e mostre a saída JSON como veio.
5. `ok: true`: a tarefa foi integrada e a worktree limpa; diga o commit e pare (não integre outra na mesma resposta).
6. `ok: false`: mostre o motivo e o campo `proximo` devolvido; worktree e patch foram preservados. Não tente de novo nem descarte nada.
