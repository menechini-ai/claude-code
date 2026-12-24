---
name: notebooklm
description: >
  Ponte entre o vault Obsidian ~/vault/secondbrain e o NotebookLM (Gemini Notebook) pela CLI
  notebooklm-py: envia notas como fontes citáveis, adiciona fontes externas (YouTube, URL,
  arquivo, Drive, texto, pesquisa), busca trechos, pergunta com citações e traz relatórios,
  mapas mentais, quizzes, flashcards, áudios, vídeos, slides e infográficos de volta ao vault.
  Use sempre que o pedido citar NotebookLM, caderno, "manda pro caderno", "atualiza o caderno",
  "pergunta ao caderno", "configura o NotebookLM", "faz um áudio/quiz/mapa mental das minhas
  notas" ou "como está o caderno", mesmo sem dizer o nome da skill. Não use para busca local no
  vault (use study-brain e memory_query) nem como substituto do ai-memory. Segredos e pastas privadas
  (`.env`, chaves, `tasks/`, `journal/`) nunca sobem, nem com confirmação do usuário: recuse e explique.
---

# ndbrain

O vault é a fonte da verdade (local, git, ai-memory). O NotebookLM é uma camada de síntese na nuvem: responde só com base nas notas enviadas e cita a fonte. Tudo se faz por um comando só.

**Antes de qualquer comando, entre na pasta desta skill**, a que contém este `SKILL.md` e a pasta `scripts/`. Todos os caminhos daqui (`scripts/nb.py`, `references/`, `tests/`) são relativos a ela, e rodar de outra pasta dá "arquivo não encontrado". O agente sabe onde a skill está pelo caminho do próprio `SKILL.md` ao carregá-la; use a pasta dele:

```bash
cd "<pasta-onde-esta-este-SKILL.md>"
python3 scripts/nb.py --help
python3 scripts/nb.py <comando> --help
```

Se a skill foi carregada por link (ex.: `~/.claude/skills/ndbrain`), entrar pelo link funciona igual. Cada chamada de shell começa do zero, então repita o `cd` na mesma linha: `cd "<pasta>" && python3 scripts/nb.py <comando>`. Alternativa sem `cd`: chame o script pelo caminho completo (`python3 "<pasta>/scripts/nb.py" <comando>`); o `nb.py` acha os próprios módulos e funciona de qualquer pasta.

## Antes de tudo: login

Antes de qualquer fluxo que fale com o NotebookLM (`sync`, `add`, `ask`, `search`, `pull`, `list`, `colecao`, `status` sem `--local`), confira o login:

```bash
cd "<pasta-desta-skill>" && python3 scripts/nb.py auth
```

- `[ok]`: siga. Uma checagem vale para a conversa toda; repita só se um comando falhar por login.
- `[ERRO]` ou CLI ausente: **pare** o fluxo, diga que o login está ausente ou expirado e mostre como resolver (`references/auth.md`; sem a CLI, `references/setup.md`). `auth login` abre uma janela do navegador: só rode se o usuário pedir.
- Não conseguiu rodar a checagem (ferramenta bloqueada)? Diga que o login **não foi verificado**; nunca presuma que está ok.

Não precisam de login: busca no vault local, `status --local`, `templates` e a recusa de enviar segredo ou pasta privada.

## Comandos

| Comando | O que faz |
|---|---|
| `setup` | instala a CLI `notebooklm-py[browser]` se faltar (via uv/pipx), acha e confirma o vault Obsidian, salva `~/.config/ndbrain/config.toml` e faz/verifica o login |
| `auth` | `auth` verifica o login; `auth login` abre o navegador; `auth refresh` renova os cookies; `--profile NOME` escolhe outro perfil Google |
| `sync` | envia/atualiza notas do vault num caderno; só reenvia o que mudou (sha256); espera `ready` e só então apaga a versão antiga; `--dry-run`, `--create`, `--prune --yes`, `--exclude` |
| `add` | adiciona fonte externa ao caderno detectando o tipo: YouTube/URL, arquivo local, Google Drive; assunto/texto livre vira pesquisa na web (deep + só citadas por padrão); `--type text` para colar texto; `--dry-run`, `--create`, `--title` |
| `search` | busca trechos nas fontes do caderno (`source search`), mostrando o `[[wikilink]]` da nota de origem ou a origem da fonte externa |
| `ask` | pergunta ao caderno; resposta citada + fontes em `[[wikilinks]]`; com `--auto-save` pesquisa antes no vault e salva em pasta existente/nova; `--save` grava na pasta do assunto ou em `inbox/` |
| `pull` | gera e baixa um artefato: `report`, `mind-map`, `quiz`, `flashcards`, `audio`, `video`, `slide-deck`, `infographic`; `--latest` só baixa o mais recente; nunca sobrescreve sem `--force` |
| `list` | lista os cadernos da conta e quais estão mapeados pelo vault |
| `colecao` | coleções do NotebookLM: `list`, `pendentes`, `add CADERNO COLEÇÃO [--create]`; caderno novo sempre termina numa coleção, e o usuário decide se é existente ou nova |
| `templates` | garante os modelos do Obsidian (`_templates/`: study, source, idea, project, article...) no vault; instala só os que faltam, nunca sobrescreve; `--check` só mostra |
| `status` | mostra o que mudou no vault e nos cadernos desde o último sync; só lê (`--local` não usa rede) |
| `doctor` | diagnóstico completo: CLI, config, login, vault, cadernos, fontes x limite de 50 |

O notebook pode ser o título/id ou `-`, que usa o `notebook_padrao` do `config.toml` (padrão: `"SecondBrain"`).

## Referências (carregue conforme a intenção)

Cada fluxo tem um arquivo curto em `references/` com o comando exato, opções e regras. **Leia só a referência do que o usuário pediu** antes de chamar o `scripts/nb.py`:

| Intenção do usuário | Referência |
|---|---|
| configurar do zero / instalar CLI / login inicial | `references/setup.md` |
| verificar, fazer ou renovar login | `references/auth.md` |
| mandar/atualizar notas do vault num caderno | `references/sync.md` |
| adicionar YouTube, URL, arquivo, Drive, texto ou assunto/pesquisa | `references/add.md` |
| buscar trechos nas fontes do caderno | `references/search.md` |
| perguntar ao caderno, pesquisar antes no vault e salvar a nota | `references/ask.md` |
| trazer o caderno/assunto para o Obsidian como estudo, artigo ou projeto completo (básico ao avançado), "sincroniza", "vira estudo/artigo/projeto" | `references/article.md` |
| trazer relatório, mapa mental, quiz, flashcards, áudio, vídeo, slides ou infográfico | `references/pull.md` |
| listar cadernos | `references/list.md` |
| coleção nova ou existente para um caderno criado, "coleção", "agrupar cadernos" | `references/colecoes.md` |
| ver o que mudou no vault e nos cadernos antes de sincronizar | `references/status.md` |
| diagnóstico / algo deu errado | `references/doctor.md` |
| gravar ou editar nota `.md`, `.base` ou `.canvas` no vault (sintaxe do Obsidian) | `references/obsidian.md` |

Os comandos do `nb.py` funcionam sem instalar nada em Claude Code ou OpenCode: o agente lê a referência e chama `python3 scripts/nb.py ...` (sempre depois do `cd` para a pasta da skill, como explicado acima). A skill fica disponível no Claude Code pelo symlink `~/.claude/skills/ndbrain` e no OpenCode pela cópia em `~/.agents/skills/ndbrain/`. Também dá para chamar a skill direto com `/ndbrain` e descrever o pedido em linguagem natural.

## Setup (uma vez, ou quando algo mudar)

```bash
python3 scripts/nb.py setup                  # interativo: detecta o vault e pergunta se está certo
python3 scripts/nb.py setup --vault ~/vault/secondbrain --yes
python3 scripts/nb.py setup --no-login --non-interactive
```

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

Se algo falhar depois: `python3 scripts/nb.py doctor` e depois `python3 scripts/nb.py auth` / `auth login`.

## Convenção de cadernos

| Caderno | Pasta do vault | Observação |
|---|---|---|
| `SecondBrain` | `study/` (menos `study/queue/`) e `video/` | padrão; cabe até 50 fontes no plano grátis |
| `SecondBrain: <Área>` | `study/<área>/` | só quando `study/` passar de 50 notas |
| `Second Brain - <Projeto>` | notas escolhidas de `projects/<projeto>/` | só a pedido; projeto pode ter conteúdo sensível |

Caderno novo (`--create`) sempre termina numa **coleção**: se a saída trouxer `COLEÇÃO PENDENTE`, pergunte ao usuário se quer adicionar a uma existente ou criar uma nova antes de seguir (`references/colecoes.md`).

**Espelho das coleções:** o vault segue `study/<coleção>/<caderno>/<nota>.md` (ex.: `study/ai/graphrag/`, `study/security/zero-trust/`), com nomes em inglês e kebab-case. A tabela `[cadernos]` do `config.toml` liga cada pasta ao título exato do caderno e `[colecoes]` liga a pasta da coleção ao nome dela; `ask --auto-save`, `pull` e `sync --por-assunto` usam esse mapa. Caderno novo: crie a pasta e adicione as duas linhas no config.

O NotebookLM não tem pastas: as pastas existem só no vault. Relatórios e respostas voltam para a pasta do assunto (`Study: Cilium` grava em `study/cilium/`) quando o nome do arquivo é solto; sem pasta do assunto, vão para `inbox/`. `tasks/` é criada mas **nunca sobe** (privacidade). `video/` guarda as notas dos vídeos adicionados.

Uma nota `.md` vira uma fonte com o título igual ao caminho relativo (`study/cilium/intro.md`), para a citação voltar como `[[wikilink]]`.

## Fluxos

**1. Mandar/atualizar notas**

```bash
python3 scripts/nb.py sync - study --create --dry-run   # mostra o plano
python3 scripts/nb.py sync - study --create             # aplica
python3 scripts/nb.py sync - study --prune --yes        # remove do caderno o que sumiu do vault
python3 scripts/nb.py sync --por-assunto --create --dry-run   # um caderno por assunto (study/ e video/)
```

Com `--por-assunto`, cada subpasta vira o seu caderno (`study/cilium/` vira "Study: Cilium"); veja `references/sync.md`. `projects/` só entra se o usuário pedir.

Mostre o `--dry-run` ao usuário antes de aplicar quando houver mais de ~10 notas novas. Se o script acusar mais de 50 fontes, divida por área (ex.: `nb.py sync "SecondBrain: Cilium" study/cilium --create`).

**2. Adicionar fonte externa**

```bash
python3 scripts/nb.py add - "eBPF no Kubernetes"                          # pesquisa na web (padrão)
python3 scripts/nb.py add - "https://www.youtube.com/watch?v=..."          # YouTube (transcrição indexada)
python3 scripts/nb.py add - "https://docs.cilium.io/en/stable/overview/intro/" --title "Cilium docs"
python3 scripts/nb.py add - ~/Downloads/artigo.pdf                         # arquivo local
python3 scripts/nb.py add - "https://docs.google.com/document/d/..."      # Google Drive
python3 scripts/nb.py add - "texto para colar" --type text --title "Anotações"
python3 scripts/nb.py add - ~/Downloads/artigo.pdf --dry-run               # mostra o plano
```

- O tipo é detectado sozinho: URL de YouTube/site, arquivo existente, link do Drive; texto livre vira **pesquisa na web** (`source add-research --import-all`) com `--mode deep` e `--cited-only` por padrão (só importa as fontes citadas no relatório; `--all-sources` importa todas, `--mode fast` acelera).
- URL de YouTube/site e Drive vão direto como fonte (`source add`), sem baixar nada localmente.
- Arquivo local: o caminho é resolvido (sem link simbólico, porque o vault é um symlink) e passado com `--type file`; arquivos nas regras `NEVER_UPLOAD` do vault ou com segredo são recusados. Caminho que parece arquivo mas não existe dá erro (não vira pesquisa).
- Antes de enviar arquivo local, URL privada ou texto para a nuvem, **confirme com o usuário** (mostre `--dry-run`).
- Respeita o limite de 50 fontes (`--force` só se o usuário pedir outro plano); `--create` cria caderno novo.
- A origem da fonte externa fica em `state.json` (chave `external`) só para aparecer nas citações de `search`/`ask`; o `sync` não mexe nela.

**3. Buscar trechos**

```bash
python3 scripts/nb.py search - "mutual authentication"
python3 scripts/nb.py search - "gateway api" --limit 5
```

**4. Perguntar (pesquisa primeiro no vault local)**

```bash
python3 scripts/nb.py ask - "me fala sobre Cilium" --auto-save
python3 scripts/nb.py ask - "como Cilium e Kubernetes se relacionam?"
python3 scripts/nb.py ask - "pergunta" --save inbox/resposta-cilium.md
```

Antes de chamar o NotebookLM, `nb_ask.py` faz uma busca local no vault (`nb_local.py`) e mostra notas e pasta existentes do assunto. Com `--auto-save` (fluxo padrão da referência `ask.md`):

- se já existe pasta do assunto (ex.: `study/cilium/`), usa essa pasta e **não recria**;
- se não existe, cria `study/<assunto>/`;
- salva a resposta como nota NOVA (`<assunto>-notebooklm.md`; se existir, `-2`, `-3`...), **nunca** sobrescreve.

- Responda ao usuário com base na resposta e cite as notas do vault com `[[wikilinks]]`.
- `--save CAMINHO` grava em local específico (nome solto vai para `inbox/`); nunca sobrescreve.
- Não use `--new` sem o usuário pedir: apaga a conversa atual do caderno no servidor e exige `--new --yes`.
- Pergunta gasta cota: plano grátis tem ~50 perguntas/dia; conversa contínua reaproveita contexto.

**5. Trazer um artefato**

```bash
python3 scripts/nb.py pull - report inbox/revisao-cilium.md --format study-guide
python3 scripts/nb.py pull - mind-map inbox/mapa-cilium.json
python3 scripts/nb.py pull - quiz inbox/quiz-cilium.md --output-format markdown
python3 scripts/nb.py pull - flashcards inbox/cards-cilium.json --difficulty medium
python3 scripts/nb.py pull - audio inbox/revisao-cilium.m4a --format deep-dive --length short
python3 scripts/nb.py pull - video inbox/video-cilium.mp4 --format explainer --style classic
python3 scripts/nb.py pull - slide-deck inbox/aula-cilium.pdf --format detailed
python3 scripts/nb.py pull - slide-deck inbox/aula-cilium.pptx --output-format pptx
python3 scripts/nb.py pull - infographic inbox/infografico-cilium.png --orientation landscape --detail concise --style professional
python3 scripts/nb.py pull - report inbox/antigo.md --latest   # baixa o mais recente sem gerar de novo
```

- `report`: `briefing-doc`, `study-guide`, `blog-post`, `custom`.
- `audio`: `deep-dive`, `brief`, `critique`, `debate`; `--length short|default|long`.
- `video`: `explainer`, `brief`, `short`; `--style auto|classic|whiteboard|kawaii|anime|watercolor|retro-print|heritage|paper-craft|custom` (`custom` exige `--style-prompt`; `--format cinematic` não é exposto porque exige plano pago AI Ultra).
- `slide-deck`: `--format detailed|presenter`, `--length default|short`; `--output-format pdf|pptx`.
- `infographic`: `--orientation landscape|portrait|square`, `--detail concise|standard|detailed`, `--style ...`.
- `quiz`/`flashcards`: `--difficulty easy|medium|hard`, `--quantity fewer|standard|more`, `--output-format json|markdown|html`.
- `data-table` não é gerado: o NotebookLM removeu a criação de novas tabelas. Para tabela, peça CSV/texto via `ask` ou baixe uma existente com `notebooklm download data-table`.
- Antes de gerar áudio/vídeo/slides/infográfico, **confirme com o usuário** (grátis: 3 áudios/dia, 10 relatórios/mapas/quizzes/dia).

**6. Conferir**

```bash
python3 scripts/nb.py doctor
python3 scripts/nb.py list
```

## Privacidade e regras

- **Nunca sobem** (bloqueados em `nb_common.NEVER_UPLOAD`): `_templates/`, `_meta.md`, `bootstrap.md`, `_lint/`, `_rules/`, `log-*.md`, `journal/`, `interviews/`, `meetings/`, `tasks/`, `inbox/`, `study/queue/`, `.obsidian/`, `.ai-memory.toml`, `.env*`, `*.pem`, `*.key`, `id_rsa*`, `*credentials*`, `secrets.*`. Arquivo com chave privada ou token conhecido (`ghp_`, `sk-ant-`, `xoxb-` etc.) é recusado com aviso. O `add` aplica a mesma lista a arquivos locais (inclusive fora do vault) e também bloqueia pastas `.ssh`, `.aws`, `.gnupg` e texto colado com segredo.
- Na dúvida sobre uma nota, não envie: pergunte ao usuário.
- Estado local (`~/.local/share/ndbrain/state.json`) guarda só caminho/sha256/id das fontes; credenciais ficam só em `~/.notebooklm`.
- O vault continua sendo a fonte da verdade: resposta do NotebookLM é síntese de IA sobre notas suas. Para virar conhecimento durável, só a pedido e pelo fluxo normal do vault (`memory_write_page`, modelos em `_templates/`). Não apague nem sobrescreva nota existente.
- A saída de `pull` e `ask --save` precisa ficar dentro do vault (o script recusa caminho fora dele ou em pastas como `.ssh`, `.aws`, `.config`). Detecção de segredo cobre chaves privadas, `ghp_`, `sk-ant-`, AWS (`AKIA`), Google (`AIza`), npm e `Bearer`.
- Sem links simbólicos dentro do vault. Antes de mexer em muito, `ai-memory commit`.

## Limites do plano grátis (conferidos em 2026-07/09; confirme em `notebooklm --help` ou no site do NotebookLM antes de depender deles)

100 cadernos · 50 fontes por caderno · ~50 perguntas/dia · 3 áudios/dia · 10 relatórios/mapas/quizzes/dia. Sem chave de API paga: é a conta Google do NotebookLM.

## Quando falhar

- Login inválido: `nb.py auth login` (com tela) ou `nb.py auth refresh`; depois `nb.py doctor`.
- `source wait` estourou: rode de novo o `sync` (só reenvia o que faltou).
- `artifact wait` falhou ou `status` != `completed`: avise com o id do artefato; não fique repetindo geração (consome cota).
- Flag desconhecida: a CLI muda com o tempo; confira `notebooklm <comando> --help` antes de inventar opção.
- API não oficial: o Google pode mudar e quebrar sem aviso; se quebrar, `nb.py doctor` e `uv tool upgrade notebooklm-py`.

## Testes

Offline: `python3 -I tests/test_nb.py`. Com conta Google real: roteiro em `docs/teste-manual.md` (use só quando o usuário pedir; gasta um pouco de cota).
