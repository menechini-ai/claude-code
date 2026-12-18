# Setup — configuração inicial

> Rode os comandos dentro da pasta da skill (`cd` para a pasta do `SKILL.md`); os caminhos `scripts/nb.py` são relativos a ela.

Configura a skill do zero: instala a CLI `notebooklm-py[browser]` se faltar, encontra e confirma o vault Obsidian, salva `~/.config/ndbrain/config.toml` e faz/verifica o login Google.

## Comando

```bash
python3 scripts/nb.py setup
```

Se o usuário passou argumentos (ex.: `--vault ~/vault/secondbrain --yes`, `--no-login`, `--non-interactive`, `--upgrade`), acrescente-os ao final respeitando as aspas.

## Regras

- O setup nunca guarda senha/cookie no `config.toml`; o login fica só em `~/.notebooklm`, gerido pela CLI.
- Se abrir uma janela do navegador para login, avise o usuário para concluir.
- Ao final, rode `python3 scripts/nb.py doctor` e resuma em até 3 linhas: vault configurado, login e próximo passo.
- Sem tela gráfica, o login precisa ser feito pelo usuário num terminal com tela: `notebooklm login` (ou `notebooklm login --browser-cookies chrome`).

## Modelos do Obsidian

O setup instala em `<vault>/_templates/` os modelos que faltarem (study, source, study-plan, idea, project, project-topic, decision, procedure, article e outros), a partir de `templates/` da skill. Nunca sobrescreve: o modelo do vault é a definição do formato. Para conferir ou instalar fora do setup: `python3 scripts/nb.py templates --check` e `python3 scripts/nb.py templates`. O `doctor` avisa quando faltar algum.
