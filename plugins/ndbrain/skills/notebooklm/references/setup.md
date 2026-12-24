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

## Passos e configuração

O que o setup faz:

1. Confere Python (3.10+) e instala a CLI com `uv tool install "notebooklm-py[browser]"` (ou pipx) se não existir; com `--upgrade` tenta atualizar.
2. Procura o vault Obsidian nesta ordem: `--vault` → `SECOND_BRAIN_VAULT` → `config.toml` → `~/vault/secondbrain` → vaults registrados em `~/.config/obsidian/obsidian.json` (e Flatpak/Snap). Valida que existe, tem notas `.md` e é legível/gravável.
3. Salva **só configuração** em `~/.config/ndbrain/config.toml`:

   ```toml
   vault = "/caminho/do/seu/vault"
   notebook_padrao = "SecondBrain"
   max_fontes = 50
   ```

   Pode mudar o arquivo à mão; para usar outro caminho, `NOTEBOOKLM_BRAIN_CONFIG=/outro/config.toml`.
4. Cria as pastas que faltarem no vault (`video/`, `study/`, `tasks/`, `projects/`; nunca mexe no que existe), instala em `_templates/` os modelos do Obsidian que faltarem (cópia padrão em `templates/` da skill; o modelo do vault sempre vale mais) e, com o login válido, garante que o caderno padrão existe na conta (`--no-notebook` pula isso).
5. Verifica o login com `notebooklm auth check --test`; se faltar e houver tela, roda `notebooklm login` (janela do navegador para o login Google). Sem tela, orienta a rodar `notebooklm login` ou `notebooklm login --browser-cookies chrome` num terminal com tela.

**Nenhuma senha/cookie vai para o `config.toml`**: o login continua guardado só em `~/.notebooklm` (da própria CLI). Nunca copie esses arquivos para o vault.
