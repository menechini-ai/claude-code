# claude-code

Marketplace de plugins do Claude Code de [menechini-ai](https://github.com/menechini-ai).

## Instalação

No Claude Code (2.1.287 ou superior):

```
/plugin marketplace add menechini-ai/claude-code
/plugin install rethinking@menechini-ai
```

## Plugins

- [`rethinking`](plugins/rethinking/): mission control para subagentes, com painel `/rethinking`, orquestrador `rethinking-run` com TDD e seis agentes especializados.
- [`gitflow`](plugins/gitflow/): protege `main` e `develop` (bloqueia commit, merge e push direto) e impede o agente de fazer merge de PR. Instalação: `/plugin install gitflow@menechini-ai`.

## Desenvolvimento

```bash
claude --plugin-dir ./plugins/rethinking     # carrega só este plugin na sessão
claude plugin validate .                     # valida marketplace e plugin
claude plugin test plugins/rethinking        # roda os testes do mod
node scripts/check-gating-catch.mjs plugins/rethinking   # hooks de bloqueio sem .catch
```

Estrutura e convenções: [`CLAUDE.md`](CLAUDE.md). Documentos de design e planos: [`docs/`](docs/).

## Licença

MIT. Veja [`LICENSE`](LICENSE).
