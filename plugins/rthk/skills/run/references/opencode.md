# Delegar código ao opencode

Vale para os passos de código: testes vermelhos e implementação verde. Detalhe do passo 4 do `SKILL.md`.

## Perguntar ao usuário (uma vez por missão)

O opencode usa outra conta e outro limite, então quem decide é o usuário, nunca o lead.

1. Se a missão não tem passo de código, não pergunte. Se `.rethinking/mission.json` já tem `executor` (missão retomada), use-o e não pergunte de novo.
2. Confira que existe: `command -v opencode`. Sem o binário, não pergunte: `executor: claude` e um `ruling` ("opencode não instalado").
3. Pergunte com AskUserQuestion, uma pergunta, antes do primeiro código (os testes vermelhos contam). Em missão com ficha, junte-a às perguntas da ficha (ainda no máximo 5):
   - "Quer que o opencode escreva o código desta missão?" Opções: "Sim, usar o opencode (Recomendado quando o limite do Claude está curto)" e "Não, só o Claude". Diga em uma linha que, se o opencode falhar, a tarefa volta ao `rthk:developer`.
   - Não é uma aprovação (sem o bloco DECISÃO NECESSÁRIA nem entrada em `approvals`).
4. Grave a resposta em `executor` (`opencode` ou `claude`). Sem resposta, `claude`: silêncio nunca liga o opencode.
5. Com `executor: claude`, pule o resto deste arquivo.

A worktree do opencode não tem o plugin: com lente, copie o corpo da skill (sem o frontmatter) para dentro do arquivo da tarefa, em vez do caminho.

1. Grave a tarefa em `.rethinking/plan/tarefa-<id>.md`: contexto (por caminho de arquivo), arquivos permitidos, `CA` e `T`. Primeira linha opcional `agente: <architect|developer|search|reviewer|security|tester>` (padrão `developer`); `--agent` no comando vale mais. Logo depois, a linha `arquivos: a, b` com os arquivos permitidos (caminho exato ou glob com `*`, relativo à raiz); o `--apply` recusa patch que toque outro arquivo. A linha também vale com marcador de lista, negrito ou como `Arquivos permitidos:`, desde que no início da linha; menção no meio da linha não conta. O opencode roda com o agente `rthk-<nome>`, gerado do plugin na worktree, com as mesmas permissões do agente do Claude (reviewer, architect e tester não editam).
2. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/opencode.mjs" .rethinking/plan/tarefa-<id>.md` **com `run_in_background: true`**: o Bash corta em 2 minutos por padrão (10 no máximo) e o opencode costuma demorar mais. Espere o aviso de término; não rode o opencode de novo nem passe ao `rthk:developer` enquanto ele roda. O resultado também fica em `.rethinking/plan/tarefa-<id>.resultado.json`. O opencode trabalha numa git worktree (`.rethinking/wt/<id>`, branch `rthk/tarefa-<id>`), nunca na árvore principal.
3. Leia o JSON de saída:
   - `fallback: false`: veja `files`. Só os arquivos permitidos? Rode `... opencode.mjs --apply <id>` (aplica o patch) e depois o tester. Fora do escopo: `--discard <id>`.
   - `fallback: true` (429, limite, erro, timeout, resposta vazia, resposta sem uso de ferramenta) ou `--apply` com `ok: false`: passe a mesma tarefa ao `rthk:developer`, sem pedir ao usuário, e anote um ruling com o motivo. Antes do fallback, rode `... opencode.mjs --discard <id>` (também quando o status for `perdido`/`ilegivel` ou o fallback disser que worktree, branch ou patch já existe): o patch fica guardado em `.rethinking/plan/arquivo/`.
   - `--apply` com `aviso` (tarefa sem a linha `arquivos:`, ou sobra de worktree ou branch): o patch foi aplicado; confira o `git diff`.
   - `--discard` com `ok: true`: worktree e branch removidos; o patch é movido para `.rethinking/plan/arquivo/tarefa-<id>.patch` (com sufixo de data se já existir).
   - `--discard` com `ok: false`: sobrou worktree ou branch (`leftovers`); o patch fica guardado.
   - Rodar de novo um id com entrega pendente (`done` e `fallback: false` com patch) não executa de novo: a saída traz a entrega gravada com `aviso`, e o lead escolhe `--apply <id>` ou `--discard <id>`.
4. Em paralelo com `executor: opencode`, cabem até 10 tarefas no opencode ao mesmo tempo, sem arquivo em comum e com dependências já `done`; o resto espera. Agende com `scheduler.mjs` (ele aplica o teto de 10), marque a tarefa como `running` no `mission.json` antes de agendar de novo e garanta que toda tarefa paralela tenha a linha `arquivos:`. O opencode não conta nos 2 subagentes do Claude. O `--apply` é um por vez, com o tester depois de cada um. Falha do opencode volta ao `rthk:developer`, que espera vaga do Claude (2 ao mesmo tempo, ou 4 com a aprovação `paralelo`); dois developers do Claude juntos usam worktree (`references/paralelo.md`). O opencode não passa pelo guarda de gitflow: o prompt proíbe commit, push e apagar arquivos, e o `git diff` do passo 7 confere.
5. O hook `scripts/sync.mjs` lembra de tudo isso depois de cada chamada e cobra a atualização do `mission.json`.

## Modelos reserva

`RTHK_OPENCODE_FALLBACK_MODELS` é uma lista ordenada, separada por vírgula, de modelos que o opencode tenta quando o principal falha (429, limite, erro, timeout ou resposta vazia). Configure no `env` de `~/.claude/settings.json` ou no shell, com ids conferidos com `opencode models`:

```
RTHK_OPENCODE_FALLBACK_MODELS=acme/modelo-a,acme/modelo-b
```

Cada modelo é tentado no máximo uma vez, sem repetir o de `--model`; item fora do formato `provedor/modelo` é ignorado com aviso no stderr. Se a variável estiver no `.claude/settings.json` do projeto, o Claude Code aplica o `env` à sessão, mas o script confere o ambiente: quando `RTHK_OPENCODE_FALLBACK_MODELS` já está no ambiente (mesmo que também esteja no settings do projeto), avisa no stderr que as reservas estão ativas e que o settings pode tê-las escolhido; quando está só no settings do projeto, não no ambiente (ou vazia no ambiente), avisa que é preciso exportá-la para ativar as reservas. Erro de worktree, de instalação dos agentes ou de coleta encerra sem tentar o próximo. Depois do último, a tarefa vai ao `rthk:developer`. Sem `--model`, todos os reservas são tentados e o primeiro aparece como `model: "padrão"`. O resultado traz `model` (quem entregou ou o último tentado) e `retried` (`[{ model, reason }]` das falhas anteriores); `--status` e o painel continuam iguais.

## Se perder a saída (corte, compactação, sessão nova)

Rode `... opencode.mjs --status <id>` antes de qualquer outra coisa:
- `running`: ainda trabalha. Espere.
- `done` com `fallback: false`: siga o passo 3 normalmente (`files`, `--apply`).
- `done` com `fallback: true`, `perdido` (o processo morreu sem gravar) ou `ilegivel`: rode `... opencode.mjs --discard <id>` (o patch fica guardado em `.rethinking/plan/arquivo/`), passe a tarefa ao `rthk:developer` e anote o ruling.
- `none`: não rodou.

Se o Bash cortar o comando, o script mata o opencode, descarta a worktree e grava `fallback: true` ("interrompido"). Com a trava ocupada a worktree pode sobrar; `--discard <id>` remove a sobra.
