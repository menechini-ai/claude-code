# ndbrain

Ponte entre um vault Obsidian (qualquer pasta de notas `.md`) e o NotebookLM (Gemini Notebook) usando a CLI [notebooklm-py](https://github.com/teng-lin/notebooklm-py). A skill envia notas do vault como fontes citáveis, adiciona fontes externas (YouTube, URL, arquivo, Google Drive, texto ou pesquisa), busca trechos, pergunta com citações e traz relatórios, mapas mentais, quizzes, flashcards, áudios, vídeos, slides e infográficos de volta para o vault.

## Atenção: biblioteca não oficial e sua responsabilidade

- A CLI `notebooklm-py`, que esta skill usa, **não é oficial**: não foi feita nem é mantida pelo Google. Ela conversa com o NotebookLM por caminhos internos que o Google não documenta nem garante.
- Por isso o Google pode mudar algo **a qualquer momento e sem aviso**, e a skill pode parar de funcionar, perder recursos ou se comportar de forma inesperada.
- O uso pode ir contra os termos de uso do NotebookLM ou do Google, e há risco de limitação ou bloqueio da conta. Não conheço um relato garantido disso, mas o risco existe e não pode ser descartado.
- O login Google fica guardado no seu computador, em `~/.notebooklm`. Quem tiver acesso a essa pasta pode agir na sua conta. Nunca a copie para o cofre, para repositórios ou para outra pessoa.
- Seus textos enviados como fontes vão para a nuvem do Google. Esta skill bloqueia diários, tarefas, rascunhos e arquivos com segredos conhecidos, mas **a decisão do que enviar é sua**. Confira com `--dry-run` antes.
- **Quem instala e usa é responsável** por avaliar esses riscos, por usar uma conta de sua escolha (considere uma conta Google separada, sem dados importantes) e por revisar o código da skill e da biblioteca antes de instalar. A skill e este repositório são fornecidos como estão, sem garantia.

## Pré-requisitos

Confira antes de começar. Cada linha mostra o comando e um exemplo do que aparece quando está certo.

| O que | Comando de conferência | Exemplo de resultado bom | Se faltar |
|---|---|---|---|
| Linux ou macOS com terminal | `uname -s` | `Linux` | Windows não é suportado diretamente (use WSL) |
| Python 3.10 ou mais novo | `python3 --version` | `Python 3.12.3` | Instale pelo gerenciador de pacotes do sistema |
| `uv` (instalador de programas Python) | `uv --version` | `uv 0.9.0` | O `setup` oferece instalar sozinho (responda `S`) |
| Navegador na mesma máquina | abrir o navegador | janela abre | Sem tela: use `setup --browser-cookies chrome` |
| Conta Google com acesso ao NotebookLM | abrir https://notebooklm.google.com | tela inicial dos cadernos | Crie ou entre na conta |
| Pasta de notas `.md` (vault Obsidian) | `ls CAMINHO_DO_COFRE` | lista de pastas e `.md` | Qualquer pasta com notas `.md` serve |
| Internet e ~200 MB livres | `df -h ~` | espaço livre | O primeiro login baixa o Chromium (~170 MB) |

Instalação automática de tudo o que falta (pergunta antes de instalar o `uv`):

```bash
python3 scripts/nb.py setup
```

O que o `setup` faz e o que sobra para você: ele instala o `uv` (com o seu "sim"), a CLI `notebooklm`, grava a configuração e abre o login. Só você faz o login na conta Google.

## Como funciona

A skill tem um `SKILL.md` curto (mapa de intenções) e uma pasta `references/` com um arquivo por fluxo (`setup`, `auth`, `sync`, `add`, `search`, `ask`, `pull`, `list`, `doctor`). Quando o usuário pede algo, o agente lê só a referência daquele fluxo e chama `scripts/nb.py` pelo caminho da pasta da skill. Não há slash commands para instalar nem manter.

## Como instalar (uma vez)

Neste texto, `PASTA_DA_SKILL` é a pasta que contém `SKILL.md` e `scripts/` (onde você baixou ou clonou a skill). Troque pelo caminho real.

**Passo 1. Confira os pré-requisitos** (tabela acima). Só o Python 3.10 e a conta Google precisam estar prontos; o resto o `setup` resolve.

**Passo 2. Rode o `setup`** dentro da pasta da skill:

```bash
cd PASTA_DA_SKILL
python3 scripts/nb.py setup
```

Ele faz, em ordem:
1. Confere o Python.
2. Se faltar o `uv` e o `pipx`, **pergunta** se pode instalar o `uv` (responda `S`).
3. Instala a CLI `notebooklm-py[browser]`.
4. Acha o seu vault (ou pergunta o caminho) e salva `~/.config/ndbrain/config.toml`, só com caminho e opções, nunca senha.
5. Cria no vault as pastas que faltarem (`video/`, `study/`, `tasks/`, `projects/`), sem mexer no que já existe. `tasks/` nunca é enviada ao NotebookLM.
6. Abre o navegador para o login Google. Na primeira vez baixa o Chromium (~170 MB). Sem tela: `python3 scripts/nb.py setup --browser-cookies chrome`.
7. Com o login válido, cria o caderno `SecondBrain` na conta se ele não existir (`--no-notebook` pula).

Opções úteis: `--vault CAMINHO` (pula a detecção), `--yes` (aceita as perguntas), `--no-notebook` (não cria o caderno), `--no-login` (configura sem logar), `--upgrade` (atualiza a CLI).

**Passo 3. Confira:**

```bash
python3 scripts/nb.py doctor
```

Todos os itens devem estar ok (um caderno ainda "não mapeado" é normal).

**Passo 4. Ligue a skill ao seu agente** (para pedir em linguagem natural):

```bash
# Claude Code: link para a pasta da skill
mkdir -p ~/.claude/skills
ln -sfn PASTA_DA_SKILL ~/.claude/skills/ndbrain

# OpenCode: cópia da pasta
mkdir -p ~/.agents/skills
cp -r PASTA_DA_SKILL ~/.agents/skills/ndbrain
```

Se `~/.agents/skills/ndbrain` já existir, atualize com `rsync -a PASTA_DA_SKILL/ ~/.agents/skills/ndbrain/` em vez de copiar de novo. A cópia do OpenCode não acompanha a pasta original: repita o `rsync` depois de qualquer mudança.

Depois é só pedir ao agente, por exemplo: *"configura o NotebookLM"* ou *"confere o diagnóstico do NotebookLM"*. Sem agente, use direto `python3 scripts/nb.py <comando>`.

Para testar tudo com a sua conta, siga `docs/teste-manual.md`.

## O que dá para pedir

Fale naturalmente com o agente (ou chame `/ndbrain` e descreva o pedido). Exemplos:

| Pedido | O que a skill faz |
|---|---|
| "configura o NotebookLM" | Instala a CLI, acha o vault, salva o `config.toml` e faz o login (`references/setup.md`) |
| "atualiza o login do NotebookLM" | Verifica, faz ou renova cookies (`references/auth.md`) |
| "manda minhas notas de estudo pro NotebookLM" | Mostra `--dry-run` e depois envia/atualiza o que mudou (`references/sync.md`) |
| "adiciona eBPF no Kubernetes ao NotebookLM" | Pesquisa na web e importa as fontes citadas (`references/add.md`) |
| "manda esse vídeo/PDF/link pro NotebookLM" | YouTube, site, arquivo local ou Google Drive como fonte (`references/add.md`) |
| "busca no caderno sobre mutual authentication" | Busca trechos com `[[wikilink]]` ou origem externa (`references/search.md`) |
| "me fala sobre Cilium no NotebookLM" | Pesquisa antes no vault, pergunta ao caderno e salva nota nova na pasta do assunto (`references/ask.md`) |
| "traz um relatório/quiz/áudio/slides do caderno" | Gera e baixa o artefato para o vault (`references/pull.md`) |
| "quais cadernos eu tenho no NotebookLM?" | Lista cadernos e mapeamento local (`references/list.md`) |
| "o NotebookLM deu erro" | Diagnóstico completo (`references/doctor.md`) |

### Adicionar fonte externa

O tipo é detectado sozinho:

- assuntos/frases (ex.: `eBPF no Kubernetes`) → pesquisa na web, `--mode deep` e `--cited-only` por padrão (importa só as fontes citadas);
- URL de YouTube ou de site → fonte direta (YouTube: transcrição indexada, sem baixar vídeo);
- caminho de arquivo existente → envia o arquivo;
- link do Google Drive → importa do Drive;
- texto colado → só com `--type text`.

Opções avançadas: `--mode fast`, `--all-sources`, `--type text`, `--dry-run`, `--create`, `--title`.

### Trazer artefatos

Tipos: `report`, `mind-map`, `quiz`, `flashcards`, `audio`, `video`, `slide-deck`, `infographic`.

- `report`: `briefing-doc`, `study-guide`, `blog-post`, `custom`.
- `audio`: `deep-dive`, `brief`, `critique`, `debate`; `--length short|default|long`.
- `video`: `explainer`, `brief`, `short`; `--style classic|whiteboard|kawaii|anime|watercolor|retro-print|heritage|paper-craft|auto` (ou `custom` com `--style-prompt`). `cinematic` não é exposto porque exige plano pago AI Ultra.
- `slide-deck`: `--format detailed|presenter`; `--output-format pdf|pptx`; `--length default|short`.
- `infographic`: `--orientation landscape|portrait|square`, `--detail concise|standard|detailed`, `--style professional|sketch-note|...`.
- `quiz`/`flashcards`: `--difficulty easy|medium|hard`, `--quantity fewer|standard|more`, `--output-format json|markdown|html`.
- `data-table` não é gerado: o NotebookLM removeu a criação de novas tabelas; para tabela peça CSV/texto no `ask` ou baixe uma existente com `notebooklm download data-table`.
- `--latest` baixa o artefato mais recente já gerado no caderno sem gerar outro (não gasta cota).

Antes de gerar áudio, vídeo, slides ou infográfico, a skill confirma com o usuário — a cota grátis é curta.

## Estrutura da skill

```text
ndbrain/
├── SKILL.md                 mapa de intenções (curto)
├── README.md                este arquivo
├── references/
│   ├── setup.md             configuração inicial
│   ├── auth.md              login e sessão
│   ├── sync.md              notas do vault -> NotebookLM
│   ├── add.md               fonte externa (YouTube, URL, arquivo, Drive, texto, pesquisa)
│   ├── search.md            busca de trechos
│   ├── ask.md               pergunta citada + pesquisa local + nota salva
│   ├── pull.md              geração e download de artefatos
│   ├── list.md              listar cadernos
│   └── doctor.md            diagnóstico
└── scripts/
    ├── nb.py                comando único: setup | auth | sync | add | search | ask | pull | list | doctor
    ├── nb_common.py         config.toml, chamadas à CLI, estado local, lista de privacidade
    ├── nb_setup.py          instala CLI, detecta vault, salva config, login
    ├── nb_auth.py           check / login / refresh
    ├── nb_sync.py           vault -> NotebookLM (só o que mudou)
    ├── nb_add.py            fonte externa: YouTube/URL, arquivo, Drive, texto, pesquisa
    ├── nb_search.py         busca trechos nas fontes
    ├── nb_ask.py            pergunta citada + wikilinks (+ nota opcional)
    ├── nb_pull.py           gera e baixa artefato (report, mapa, quiz, áudio, vídeo, slides, infográfico)
    ├── nb_local.py          busca local no vault e escolhe/cria pasta do assunto
    ├── nb_list.py           lista cadernos
    └── nb_doctor.py         diagnóstico
```

## Uso direto pelo terminal

Tudo pode ser chamado sem agente:

```bash
cd PASTA_DA_SKILL

python3 scripts/nb.py setup
python3 scripts/nb.py doctor
python3 scripts/nb.py sync - study --create --dry-run
python3 scripts/nb.py sync - study --create
python3 scripts/nb.py add - "eBPF no Kubernetes"
python3 scripts/nb.py add - "https://www.youtube.com/watch?v=..."
python3 scripts/nb.py add - ~/Downloads/artigo.pdf --dry-run
python3 scripts/nb.py add - ~/Downloads/artigo.pdf
python3 scripts/nb.py search - "mutual authentication"
python3 scripts/nb.py ask - "me fala sobre Cilium" --auto-save
python3 scripts/nb.py ask - "resuma Cilium" --save inbox/resumo-cilium.md
python3 scripts/nb.py pull - report inbox/revisao-cilium.md --format study-guide
python3 scripts/nb.py pull - slide-deck inbox/aula-cilium.pdf --format detailed
python3 scripts/nb.py pull - video inbox/video-cilium.mp4 --format explainer --style classic
python3 scripts/nb.py pull - infographic inbox/infografico-cilium.png --style professional
python3 scripts/nb.py pull - report inbox/antigo.md --latest
python3 scripts/nb.py list
python3 scripts/nb.py auth
```

O `-` no lugar do caderno usa o `notebook_padrao` do `config.toml`. `python3 scripts/nb.py <comando> --help` mostra todas as opções.

## Configuração e estado

`~/.config/ndbrain/config.toml` (criado pelo `setup`; **não guarda senha nem cookie**):

```toml
vault = "/caminho/do/seu/vault"
notebook_padrao = "SecondBrain"
max_fontes = 50
```

- O login do NotebookLM fica só em `~/.notebooklm`, gerido pela CLI. Nunca copie cookies para o vault nem para o `state.json`.
- O mapeamento do sync fica em `~/.local/share/ndbrain/state.json` (caminho, sha256 e id da fonte); fontes externas adicionadas por `add` ficam na chave `external` (tipo, origem, título) só para mostrar a origem nas citações. Pode apagar: o próximo `sync` reenvia as notas; as fontes externas continuam no caderno, só perdem a origem local nas citações.
- Variáveis opcionais: `NOTEBOOKLM_BRAIN_CONFIG`, `SECOND_BRAIN_VAULT`, `NOTEBOOKLM_BRAIN_HOME`, `NOTEBOOKLM_BIN`.

## Convenção de cadernos

| Caderno | Pasta do vault |
|---|---|
| `SecondBrain` | `study/` (menos `study/queue/`) |
| `SecondBrain: <Área>` | `study/<área>/` (quando passar de 50 notas) |
| `Second Brain - <Projeto>` | notas escolhidas de `projects/<projeto>/` (só a pedido) |

Cada nota `.md` vira uma fonte com o título igual ao caminho relativo (`study/cilium/cilium.md`), então a citação volta como `[[study/cilium/cilium]]`.

## Privacidade e regras

- **Nunca sobem**: `_templates/`, `_meta.md`, `bootstrap.md`, `_lint/`, `_rules/`, `log-*.md`, `journal/`, `interviews/`, `meetings/`, `tasks/`, `inbox/`, `study/queue/`, `.obsidian/`, `.ai-memory.toml`, `.env*`, `*.pem`, `*.key`, `id_rsa*`, `*credentials*`, `secrets.*`. Arquivo com chave privada ou token conhecido (`ghp_`, `sk-ant-`, `xoxb-` etc.) é recusado com aviso. O `add` aplica a mesma lista a arquivos locais (inclusive fora do vault) e bloqueia pastas `.ssh`, `.aws`, `.gnupg` e texto colado com segredo.
- Antes de enviar arquivo local, URL privada ou texto para a nuvem do Google com `add`, a skill confirma com o usuário.
- A skill nunca sobrescreve nota ou arquivo existente (`--save` e `pull` recusam; `pull --force` só quando pedido).
- `--new` no `ask` apaga a conversa do caderno no servidor: só com `--new --yes` e só se o usuário pedir.
- O vault continua sendo a fonte da verdade; resposta do NotebookLM é síntese de IA e não vira conhecimento durável sem pedido (`memory_write_page`).
- Limites do plano grátis (snapshot 2026): 100 cadernos, 50 fontes/caderno, ~50 perguntas/dia, 3 áudios/dia, 10 relatórios/mapas/quizzes/dia. Sem chave de API paga.

## Solução de problemas

- **Login inválido**: `python3 scripts/nb.py auth login` (abre o navegador; precisa de tela) ou `auth refresh`; depois `nb.py doctor`.
- **CLI não encontrada**: `python3 scripts/nb.py setup` instala via `uv tool install "notebooklm-py[browser]"`. Se `~/.local/bin` não estiver no `PATH`, o setup avisa.
- **Passou de 50 fontes**: divida por área, ex.: `nb.py sync "SecondBrain: Cilium" study/cilium --create`; fontes externas contam no mesmo limite.
- **`artifact wait` não concluiu**: não repita a geração (gasta cota); veja o id do artefato informado.
- **Flag desconhecida**: a CLI muda com o tempo; confira `notebooklm <comando> --help`.
- **API não oficial**: o Google pode mudar sem aviso; atualize com `uv tool upgrade notebooklm-py`.


## Teste manual

Roteiro passo a passo para quem usa a skill pela primeira vez, com pasta de teste descartável: `docs/teste-manual.md`. Testes offline: `python3 -I tests/test_nb.py`.
