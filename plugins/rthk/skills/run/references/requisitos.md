# Requisitos para usar o /rthk:run

Confira antes de despachar qualquer agente. Obrigatório faltando: pare e diga o que falta. Opcional faltando: siga, e a limitação entra em "Validação" ou "Pendências" do resultado.

## Ferramentas que o orquestrador precisa ter

Você não consegue conferir isso por script: veja se elas estão na sua lista de ferramentas e se a permissão foi concedida. Se faltar uma obrigatória, diga qual e pare.

| Ferramenta | Para quê | Obrigatória | Se faltar |
| --- | --- | --- | --- |
| `Agent` | despachar os subagentes | sim | sem enxame: só a tarefa pequena (até 2 arquivos), feita direto |
| `Write` | gravar `mission.json` e os arquivos de `plan/` | sim | o painel e o checklist não funcionam: pare |
| `Read` e `Bash` | ler arquivos, rodar testes, `git` e o checklist | sim | pare |
| `AskUserQuestion` | a ficha e as decisões (Aprovar, Rejeitar, Ajustar) | só para decidir | a ficha pode ser perguntada em texto; na decisão, grave `status: "blocked"` com `pendencias`: resposta em texto não libera `approved` |

## Ferramentas de cada subagente (já definidas nos agentes)

| Agente | Ferramentas | Observação |
| --- | --- | --- |
| `architect`, `reviewer` | `Read`, `Glob`, `Grep` | só leitura |
| `developer` | `Read`, `Glob`, `Grep`, `Edit`, `Write`, `Bash` | o único que escreve código |
| `qa` | `Read`, `Glob`, `Grep` | só leitura; entra com risco `medio` ou mais |
| `tester`, `security` | `Read`, `Glob`, `Grep`, `Bash` | `Bash` só para testes, lint e auditoria |
| `search` | `Read`, `Glob`, `Grep`, `WebSearch`, `WebFetch` | só entra se faltar contexto; a rede fica com ele; pode rodar no opencode |
| `pr-audit` | `Read`, `Glob`, `Grep`, `Bash` | `Bash` só para ler PR e diff (`gh pr view/diff/checks`, `git diff/log`); nunca faz merge |
| `docs` | `Read`, `Glob`, `Grep`, `Edit`, `Write` | só `*.md` e `.env.example`; o plugin recusa o resto |

## Ambiente e higiene (`checklist.mjs --requisitos` confere)

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs" --requisitos
```

| Item | Obrigatório | Por quê | Se faltar |
| --- | --- | --- | --- |
| `git` e repositório | sim | o guarda de gitflow, o `git diff` do passo 7 e as branches dependem dele | pare |
| branch que não seja `main` nem `develop` | sim | o guarda bloqueia commit nelas | peça uma `feature/*` saída de `develop` |
| Node 22 ou superior | não | o checklist e o guarda só foram testados no Node 22 (o do CI) | siga e diga que não foi testado |
| `.rethinking/` no `.gitignore` | não | o estado da missão não deve ser commitado | avise o usuário; não commite essa pasta |
| `gitleaks` | não | o `security` procura segredos com ele | o `security` marca `não verificado: segredos` |
| `gh` | não | abrir o PR | o PR é aberto à mão pelo usuário |
| `worktrees` | não | worktree em `.rethinking/wt/` sem tarefa `running` viva é órfã e atrapalha `--apply` e o diff | descarte com `opencode.mjs --discard <id>` e `git worktree prune` |
| `mission-branch` | não | a spec mais nova aponta branch diferente da atual: você pode estar retomando a missão errada | pare e confira a branch/missão certa |
| `hooks` | não | `hooks/hooks.json` com evento faltando ou script/módulo ausente deixa guarda ou sync desconectados | reinstale o plugin ou reporte o defeito |
| `plugin` | não | `plugin.json` e a entrada no `marketplace.json` divergem em versão ou origem | reinstale/atualize o plugin; no release alinhe as versões |

## Fora do script

- **Claude Code 2.1.287 ou superior** (README do plugin). O plugin depende dos módulos e hooks dessa versão.
- **Plano Pro, sem uso extra.** O plugin lê a janela do plano e avisa em 90%, 95% e 100%. Nunca ative uso extra nem chave de API paga.
- **O comando de teste do projeto** (README ou `CLAUDE.md`, seção "Verificação"). O `tester` precisa dele; sem ele, tudo vira `não verificado`.
- **Um linter**, se o projeto tiver. Sem linter, o `security` escreve `não verificado: lint`.
