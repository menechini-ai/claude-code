# Marketplace de plugins

Marketplace `menechini-ai` com plugins do Claude Code.

## Estrutura

- `.claude-plugin/marketplace.json`: catálogo. Todo plugin em `plugins/` precisa de uma entrada aqui.
- `plugins/<nome>/`: um plugin. `mod/` guarda o código TypeScript dos hooks e os testes (`*.test.ts`); `hooks/hooks.json` aponta para `../mod/register.tsx`.
- `docs/`: notas locais de design e plano. Está no `.gitignore` e não é commitada.
- `scripts/`: checagens que rodam à mão e no CI.

## Regras

Orientação por tipo de arquivo vive em `.claude/rules/` (`mods.md`, `plugins.md`, `testing.md`) e só é carregada ao editar arquivos daquele tipo.

## Verificação

- `claude plugin validate .`: marketplace e plugin.
- `claude plugin test plugins/rthk`: testes do mod (não precisa de Bun).
- `node --test 'plugins/rthk/scripts/*.test.mjs'`: testes do guarda de gitflow do plugin `rthk`.
- `node scripts/check-evals.mjs`: estrutura dos casos de eval (`plugins/*/evals/`), sem chamar modelo; roda no CI. Rodar os evals de verdade (`claude plugin eval`) gasta o limite do plano e é só à mão.
- `node scripts/check-gating-catch.mjs plugins/rthk`: todo hook de bloqueio (`agent.spawn`, `tool.call`, `session.send`, `session.receive`) precisa de `.catch`. Um hook que falha é ignorado; o `.catch` decide se a ação passa ou é recusada.

## Convenções

- Os tipos em `plugins/rthk/.claude-plugin/types/` são gerados pelo Claude Code ao carregar o plugin com `--plugin-dir`; não são versionados.
- README de plugin descreve o conteúdo e como rodar os testes; detalhe de design e plano vai na descrição do PR.
- O CI (`.github/workflows/ci.yml`) roda validate, lint e security em todo PR.
