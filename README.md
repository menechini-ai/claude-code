# claude-code

Marketplace de plugins do Claude Code de [menechini-ai](https://github.com/menechini-ai).

## Instalação

No Claude Code (2.1.287 ou superior):

```
/plugin marketplace add menechini-ai/claude-code
/plugin install rethinking@menechini-ai
/reload-plugins
```

Depois, `/rthk` abre o painel e `/rethinking:rethinking-run <tarefa>` roda uma missão. Detalhes no [README do plugin](plugins/rethinking/README.md).

## Plugins

- [`rethinking`](plugins/rethinking/): mission control para subagentes. Traz o painel `/rthk` (árvore de agentes, linha do tempo, decisões pendentes), o orquestrador `rethinking-run` (spec aprovada por você, BDD e TDD, validação com severidade), seis agentes especializados, aviso do limite do plano e um guarda de gitflow que bloqueia commit, merge e push direto em `main` e `develop`.

## Desenvolvimento

```bash
claude --plugin-dir ./plugins/rethinking     # carrega só este plugin na sessão
claude plugin validate .                     # valida marketplace e plugin
claude plugin test plugins/rethinking        # roda os testes do mod
node scripts/check-gating-catch.mjs plugins/rethinking   # hooks de bloqueio sem .catch
```

Estrutura e convenções: [`CLAUDE.md`](CLAUDE.md).

## Licença

MIT. Veja [`LICENSE`](LICENSE).
