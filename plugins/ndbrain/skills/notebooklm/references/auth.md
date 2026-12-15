# Auth — login e sessão

> Rode os comandos dentro da pasta da skill (`cd` para a pasta do `SKILL.md`); os caminhos `scripts/nb.py` são relativos a ela.

Verifica, faz ou renova o login do NotebookLM.

## Comandos

```bash
python3 scripts/nb.py auth            # verifica o login (check)
python3 scripts/nb.py auth login      # abre o navegador para o login Google
python3 scripts/nb.py auth refresh    # renova os cookies sem abrir o navegador
```

- `--profile NOME` / `-p NOME` escolhe outro perfil Google.
- Use `login` quando o login estiver ausente ou expirado e houver tela; avise o usuário para concluir a janela do navegador.
- Use `refresh` para tentar renovar sem abrir o navegador.
- Resuma o resultado em 1 ou 2 linhas.
