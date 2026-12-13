# gitflow

Protege `main` e `develop`. Um hook `PreToolUse` no Bash bloqueia (código de saída 2) o que o gitflow do projeto proíbe e devolve o motivo ao modelo.

## O que bloqueia

- `git commit`, `merge`, `cherry-pick`, `revert` e `am` estando em `main` ou `develop`.
- `git push` com destino `main` ou `develop` (`origin main`, `HEAD:main`, `+x:refs/heads/develop`, `--delete main`), `git push` sem destino estando numa branch protegida, e `--all` e `--mirror`.
- `git pull` em branch protegida sem `--ff-only`.
- `gh pr merge`, em qualquer branch: o merge é feito por uma pessoa.

Reconhece `git -C <pasta>`, `cd <pasta> && git ...`, opções globais (`-c`, `--no-pager`), variáveis de ambiente e `sudo` antes do `git`, `bash -c "..."` e subshell.

## Limites

- Compara o texto do comando. Formas que escondem o `git` (variável com o nome do comando, script que o chama, alias) não são vistas.
- Erro interno do script sai com código 1, que não bloqueia: o comando segue e o aviso aparece. É a escolha para não travar o git inteiro por causa de um bug do guarda.
- Não valida o nome da branch nem bloqueia force push em branch que não seja `main` ou `develop`.

## Conteúdo

- `hooks/hooks.json`: registra o hook.
- `scripts/guard.mjs`: o guarda (`check` é a função testável).
- `scripts/guard.test.mjs`: testes.

## Testes

```bash
node --test 'plugins/gitflow/scripts/*.test.mjs'
```
