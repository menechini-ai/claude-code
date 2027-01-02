# Execução paralela com worktree

Vale quando há **2 ou mais escritores prontos** (tarefas `developer`/`docs` sem dependência pendente, com arquivos na spec e sem arquivo em comum). Com um escritor só, siga o fluxo normal.

Ciclo por tarefa: `scheduler` → `integrate criar` → `Agent` com `#<id>` → `integrate coletar` → `integrate integrar` → `done`. A worktree nasce do HEAD atual da feature (o `isolation: "worktree"` nativo nasce da `main` e perde o trabalho da feature; nunca use).

## 1. Agendar

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/scheduler.mjs" [--spec <arquivo>] [--max <n>]
```

Sem `--spec`, lê a spec mais nova de `.rethinking/plan/`. `--max` padrão é 2; com a aprovação `paralelo` em `approvals`, 4. Com `executor: opencode` no `mission.json`, cabem até 10 tarefas no opencode ao mesmo tempo: o padrão sobe para 10 e o `--max` fica limitado a 10. A saída é uma linha JSON `{ ready, waiting }`: `ready` traz os ids prontos (maior cadeia de dependentes primeiro, empate pelo menor id) e `waiting` traz `{ id, reason }` para cada espera (`dependência pendente: ...`, `sem arquivos na spec`, `arquivo em comum com a tarefa ...`, `sem vaga`). O script só lê; o teto de despachos e a janela do plano continuam no mod.

## 2. Criar a worktree

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/integrate.mjs" criar <id> --arquivos a,b
```

Devolve `{ ok, id, worktree, base, branch, files }` ou `{ ok: false, reason }`. Cria `.rethinking/wt/<id>` na branch `rthk/tarefa-<id>` e grava `.rethinking/plan/tarefa-<id>.wt.json` com `id`, `goal`, `files`, `base`, `branch` e `at`.

Recusa sem apagar nada: branch protegida (`main`, `develop`, `master`, HEAD solto), caminho absoluto ou com `..`, registro já existente para o id, arquivo em comum com outro registro, arquivo da tarefa com mudança local sem commit, ou worktree/branch/patch já existente.

## 3. Despachar o agente

Use a descrição começando por `#<id>` (`#2 [backend] criar endpoint`). Com o registro cujo `goal` é o da missão atual, o mod aponta o `cwd` do agente para a worktree; registro de outra missão é ignorado.

- O agente só escreve com `Edit`/`Write` dentro da worktree ou em `/tmp`.
- Outro escritor (`developer`/`docs`) em paralelo precisa de worktree própria: o mod recusa misturar um com registro e outro sem.
- Descreva os arquivos no resultado com **caminho relativo à raiz** (não o caminho absoluto dentro da worktree), para `result-check.mjs` e a linha `arquivos:` casarem.
- Subagente não roda `criar`, `coletar` nem `integrar`; isso é do lead.

## 4. Coletar o patch

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/integrate.mjs" coletar <id>
```

Devolve `{ ok, id, files, patch }`. O patch é o diff contra a base da worktree (não contra o HEAD dela), então inclui o que o agente commitou lá dentro. Fica em `.rethinking/plan/tarefa-<id>.patch`.

## 5. Integrar um por vez

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/integrate.mjs" integrar <id> --verificar "<cmd>" [--verificar "<cmd>"] --mensagem "<m>"
```

Rode esse comando com `timeout: 600000` no Bash: o padrão de 120 s corta a verificação, que tem teto de 600 s.

Sob trava `.rethinking/integracao`, uma integração por vez. O script:

1. Confere a branch (a mesma do registro) e que ela não é protegida; confere os arquivos permitidos (do registro; sem ele, da linha `arquivos:` de `tarefa-<id>.md`; sem lista, recusa) e que estão sem mudança local.
2. Recusa comando que o guarda de gitflow bloqueia ou que contém `git push`.
3. Aplica o patch e roda cada `--verificar` na raiz do projeto, com teto de 600 s.
4. Se a verificação falha: desfaz o patch (`git apply -R`), mantém patch e worktree e devolve `{ ok: false, reason, patch, comando }`.
5. Se passa: `git add` e `git commit` só dos arquivos do patch (o que o usuário tinha em stage fica de fora), com identidade e hooks do usuário, e apaga worktree, patch e registro (`cleanTask`). Devolve `{ ok, id, commit, files }`.

Nunca faz push, nunca integra em `main`, `develop` ou `master`. O commit de integração local na feature é autorizado; o resto do gitflow continua valendo.

## 6. Marcar `done`

Só depois de `integrar` com `ok: true`. O mod recusa `mission.json` com tarefa `done` que ainda tem registro de worktree. Rode `result-check.mjs` depois da integração: o diff na árvore principal só tem os arquivos então. Depois de cada `integrar` e antes de marcar `done`, rode `/rthk:verify` (ou `proof.mjs status` e cada comando pendente, um Bash por vez, exatamente como está na spec) até os `CA` da spec ficarem provados: o mod não registra comando de agente em worktree, então a prova só nasce na árvore principal.

## Fila e recusas

- `node "${CLAUDE_PLUGIN_ROOT}/scripts/integrate.mjs" fila` lista os registros pendentes com `patch: true|false`. O `/rthk:integrate` mostra a fila e integra uma tarefa por vez.
- Falha ou recusa preserva worktree e patch; mostre o motivo e o `proximo` devolvido (traz `git apply -R <patch>` quando o patch já está aplicado e como descartar com `opencode.mjs --discard <id>`).
- Se a tarefa de worktree voltar ao `rthk:developer` (`--apply` com `ok: false`, resultado `perdido`/`ilegivel` ou recusa "já existe"), rode antes `node "${CLAUDE_PLUGIN_ROOT}/scripts/opencode.mjs" --discard <id>`: o patch é movido para `.rethinking/plan/arquivo/` e o developer não é mandado para a worktree antiga.
- Worktree com registro pendente não é órfã para `checklist.mjs --requisitos` nem para o `/rthk:doctor`.
- `integrate.mjs` não está em `allowed-tools`: o pedido de permissão mostra o comando de verificação.
