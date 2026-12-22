# Delegar código ao opencode

Vale para os passos de código: testes vermelhos e implementação verde. Detalhe do passo 4 do `SKILL.md`.

1. Grave a tarefa em `.rethinking/plan/tarefa-<id>.md`: contexto (por caminho de arquivo), arquivos permitidos, `CA` e `T`.
2. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/opencode.mjs" .rethinking/plan/tarefa-<id>.md`. O opencode trabalha numa git worktree (`.rethinking/wt/<id>`, branch `rthk/tarefa-<id>`), nunca na árvore principal.
3. Leia o JSON de saída:
   - `fallback: false`: veja `files`. Só os arquivos permitidos? Rode `... opencode.mjs --apply <id>` (aplica o patch) e depois o tester. Fora do escopo: `--discard <id>`.
   - `fallback: true` (429, limite, erro, timeout, resposta vazia) ou `--apply` com `ok: false`: passe a mesma tarefa ao `rthk:developer`, sem pedir ao usuário, e anote um ruling com o motivo.
4. O opencode não conta nos 2 subagentes em paralelo, mas dois no mesmo arquivo nunca rodam juntos. Ele não passa pelo guarda de gitflow: o prompt proíbe commit, push e apagar arquivos, e o `git diff` do passo 7 confere.
5. O hook `scripts/sync.mjs` lembra de tudo isso depois de cada chamada e cobra a atualização do `mission.json`.
