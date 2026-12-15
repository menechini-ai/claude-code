# claude-code

Marketplace de plugins do Claude Code de [menechini-ai](https://github.com/menechini-ai).

## Instalação

No Claude Code (2.1.287 ou superior):

```
/plugin marketplace add menechini-ai/claude-code
/plugin install rthk@menechini-ai
/plugin install ndbrain@menechini-ai
/reload-plugins
```

Depois, `/rthk` abre o painel, `/rthk:run <tarefa>` roda uma missão e `/rthk:status`, `/rthk:tasks` e `/rthk:doctor` mostram o andamento. Detalhes no [README do plugin](plugins/rthk/README.md).

O `ndbrain` traz o comando `/ndbrain`, que lista os cadernos do NotebookLM, e a skill `/ndbrain:notebooklm`. Detalhes no [README do plugin](plugins/ndbrain/README.md).

## Plugins

- [`rthk`](plugins/rthk/): mission control para subagentes. Traz o painel `/rthk` (árvore de agentes, linha do tempo, decisões pendentes), o orquestrador `/rthk:run` (spec aprovada por você, BDD e TDD, validação com severidade), seis agentes especializados, aviso do limite do plano e um guarda de gitflow que bloqueia commit, merge e push direto em `main` e `develop`.
- [`ndbrain`](plugins/ndbrain/): ponte entre o vault Obsidian e o NotebookLM pela CLI `notebooklm-py`. Traz a skill `notebooklm` (enviar notas como fontes, perguntar com citações, trazer relatórios) e o comando `/ndbrain`, que mostra no chat e no painel os cadernos da conta e quantas notas do vault estão mapeadas em cada um. Só lê a conta.

## Desenvolvimento

```bash
claude --plugin-dir ./plugins/rthk     # carrega só este plugin na sessão
claude plugin validate .                     # valida marketplace e plugin
claude plugin test plugins/rthk        # roda os testes do mod
claude --plugin-dir ./plugins/ndbrain  # carrega o ndbrain (comando /ndbrain)
claude plugin test plugins/ndbrain     # roda os testes do mod do ndbrain
node scripts/check-gating-catch.mjs plugins/rthk   # hooks de bloqueio sem .catch
```

Estrutura e convenções: [`CLAUDE.md`](CLAUDE.md).

## Licença

MIT. Veja [`LICENSE`](LICENSE).
