# rthk

Mission control para subagentes e times de agentes no Claude Code: quem está rodando, o que cada um faz, quem iniciou quem, quem conversa com quem e como as tarefas se sobrepõem. Inclui um orquestrador que planeja, pede a sua aprovação da spec, escreve os testes primeiro, implementa, valida e entrega, além de um guarda que protege `main` e `develop`, um ledger de lições entre missões e um atestado que prende a evidência da entrega ao diff.

Termos usados aqui: **subagente** é um agente auxiliar que o agente principal chama para uma tarefa; **mod** é código TypeScript que muda a interface do Claude Code (aqui, o painel); **hook** é um gancho que roda quando algo acontece (por exemplo, antes de um comando).

## Instalação

No Claude Code (2.1.287 ou superior):

```
/plugin marketplace add menechini-ai/claude-code
/plugin install rthk@menechini-ai
/reload-plugins
```

Para testar sem instalar: `claude --plugin-dir ./plugins/rthk`.

Quem usava o plugin `gitflow` separado: ele foi incorporado aqui. Desinstale o `gitflow` e use só o `rthk`.

## Vindo da 0.4.3

`node plugins/rthk/scripts/project.mjs init --importar` cria o projeto e importa as missões que já existem em `.rethinking/missions/`. Só cria arquivos em `.rethinking/projects/`; o resto de `.rethinking/` fica intacto. `--dry-run` lista o que seria importado sem criar `projects/` nem gravar nada. A versão 0.4.3 do plugin continua lendo o estado, porque ignora `projects/`.

Depois de importar, a nota do checklist de uma missão antiga sem `## Provas` pode cair (de 99 para 93 no exemplo de `project.test.mjs` T7): com projeto, a spec antiga passa a ser cobrada; os arquivos dela não mudam.

## Requisitos

| Precisa de | Obrigatório | Observação |
| --- | --- | --- |
| Claude Code 2.1.287 ou superior | sim | o plugin usa módulos e hooks dessa versão |
| `git`, em repositório, numa `feature/*` | sim | o guarda bloqueia commit em `main` e `develop` |
| Ferramentas `Agent`, `Write`, `Read` e `Bash` liberadas | sim | sem `Agent`, só a tarefa pequena, feita direto |
| `AskUserQuestion` liberada | só para decidir | sem ela, a decisão vai em texto e a missão fica `blocked` |
| Node 22 ou superior | não | o checklist e o guarda só foram testados no Node 22 (o do CI) |
| `gitleaks` | não | sem ele, o `security` marca `não verificado: segredos` |
| `gh` | não | sem ele, você abre o PR à mão |
| `.rethinking/` no `.gitignore` | não | evita commitar o estado da missão |

Para conferir o ambiente: `node plugins/rthk/scripts/checklist.mjs --requisitos` (o `/rthk:run` já faz isso no passo 0). Além dos itens acima, ele avisa sobre worktrees órfãs em `.rethinking/wt/`, spec de missão de outra branch, hooks desconectados e versão ou origem divergente no marketplace. Detalhe em `skills/run/references/requisitos.md`.

## Como usar

| Comando | O que faz |
| --- | --- |
| `/rthk` | Abre o painel ao vivo. |
| `/rthk demo` | Abre o painel com dados de exemplo, sem gastar agentes. |
| `/rthk:run <tarefa>` | Roda uma missão completa (veja o fluxo abaixo). |
| `/rthk:status` | Resumo da missão atual: objetivo, status, tarefas por estado e decisão pendente. |
| `/rthk:tasks` | Lista as tarefas da missão (agente, estado, dependências) e as da spec mais recente. |
| `/rthk:project` | Cria, mostra e atualiza o projeto que dura entre missões (veja [Projeto](#projeto)). |
| `/rthk:integrate` | Mostra a fila de tarefas paralelas e integra uma por vez, com verificação e commit local. |
| `/rthk:verify` | Roda o que falta para provar cada critério da spec (`## Provas`) e mostra critério por critério; o mod registra a evidência. |
| `/rthk:report` | Relatório da missão: agentes, duração, tokens por modelo, recusas e por que cada agente entrou. `--todas` compara as missões. |
| `/rthk:doctor` | Confere branch, pastas locais, missão, worktrees, hooks e versão/entrada do plugin no marketplace. |

`/rthk:status`, `/rthk:tasks` e `/rthk:doctor` só leem arquivos locais (`.rethinking/` e arquivos do plugin) e rodam no modelo Haiku. O painel continua em `/rthk`, porque comandos registrados pelo mod não aceitam `:` no nome.

O painel mostra a missão e o progresso, a árvore de agentes (o principal no topo e cada subagente sob quem o iniciou, com tipo, modelo, ação atual e chamadas de ferramenta), a linha do tempo de sobreposição, as mensagens entre agentes e o feed de atividade. A caixa **DECISÃO NECESSÁRIA** só aparece quando existe uma decisão sua pendente. Uma linha de status mostra a contagem ao vivo e um aviso resume tudo quando o time termina. Do opencode, o painel mostra só os resultados da missão atual; sem missão, nenhum (os arquivos ficam no disco). Cada linha do opencode mostra em "O QUE FEZ" até 30 entradas de ferramenta e arquivo ou comando, com o que parece credencial mascarado; a linha de uma tentativa com falha não aparece quando a tarefa dela já está `done`.

### Visões do painel

Além do painel ao vivo, as teclas abrem seis visões lidas do estado gravado (só leitura):

| Tecla | Visão | O que mostra |
| --- | --- | --- |
| `p` | Projetos | objetivos, progresso e riscos |
| `a` | Agentes | ativos, owner, objetivo, histórico e bloqueios |
| `m` | Missões | ciclo de vida, ondas de dependência, critérios e responsáveis |
| `e` | Execução | branch, worktrees, fila de integração, paralelismo, tempo e tokens |
| `g` | Governança | aprovações pendentes e registradas, decisões, achados, violações e bloqueios |
| `t` | Entrega | critérios, evidências, artefatos, relatórios, commits e não verificado |

Dentro de uma visão, `b` volta ao painel ao vivo e `r` relê o estado. No painel ao vivo, `r`, `c`, `b` do detalhe e `1` a `9` seguem iguais.

- **Saúde:** aparece em toda visão com cor, palavra e motivos. É vermelha com missão, tarefa ou delegação `blocked`, evento `violation` ou risco `critico` aberto; amarela com aprovação pendente, risco `alto` aberto ou critério vencido; verde sem nenhum desses.
- **Limites:** os dados são um retrato da hora da leitura (a tela mostra a idade e, se a missão mudar, pede `r`); os commits vêm do `git log` entre o primeiro e o último evento da missão, então são aproximados e podem incluir commit de outro trabalho; o progresso do projeto conta os critérios (`done_when`) dos objetivos `done` sobre o total dos não `dropped`.

## Fluxo da missão

```
especificar -> portão da spec (você aprova) -> testes primeiro (vermelho)
           -> implementar (verde) -> validar -> corrigir -> entregar
```

1. **Especificar:** o `architect` confirma o objetivo e as premissas (uma única pergunta se algo essencial for ambíguo) e devolve a spec. O orquestrador grava em `.rethinking/plan/` (formato em `skills/run/references/spec.md`): requisitos, cenários **BDD** (descrever o comportamento em frases "Dado, quando, então"), critérios de aceitação, provas por critério (`## Provas`: comandos, `revisão` ou `não verificado`), testes ligados a cada critério e tarefas.
2. **Portão da spec:** nada é codificado antes de você aprovar. "Ajustar" volta ao `architect`. Tarefa pequena (até 2 arquivos, sem mudar interface, dados nem CI) pula a spec e o portão. Se o passo mudar interface pública, dados ou arquitetura, o `architect` devolve também um design (`references/design.md`: abordagem, alternativas descartadas e impacto), aprovado no mesmo portão.
3. **Testes primeiro (vermelho):** o `developer` escreve só os testes planejados (**TDD**: o teste vem antes do código) e o `tester` confirma que eles falham pelo motivo esperado. Teste que já passa, ou que falha por erro de sintaxe, volta ao `developer`. Passo sem código testável (docs, config) fica isento, com o motivo registrado.
4. **Implementar (verde):** o `developer` implementa até os testes passarem, sem alterar os testes combinados. No máximo 2 subagentes do Claude ao mesmo tempo (4 com a aprovação `paralelo`); com `executor: opencode`, cabem até 10 tarefas no opencode ao mesmo tempo.
5. **Validar:** `tester`, `reviewer` e, quando há segredos, rede, comandos ou permissões, `security`. Os achados saem como `[GRAVIDADE|confiança] arquivo:linha` (`CRITICO`, `IMPORTANTE` ou `INFO`; confiança `alta`, `media` ou `baixa`), e o que não foi checado vira `não verificado: X`. O `reviewer` devolve um relatório (`references/review.md`: tabela de critérios, achados e o que não foi verificado), gravado como `plan/review-<carimbo>.md`, e fecha com `PASS`, `FAIL-IMPL`, `FAIL-DESIGN` ou `FAIL-SPEC`.
6. **Corrigir:** `FAIL-IMPL` volta ao `developer`, `FAIL-DESIGN` ao `architect` e `FAIL-SPEC` ao portão da spec. No máximo 2 voltas; depois vira uma decisão sua.
7. **Entregar:** confere o `git diff`, roda o checklist e, com ele ok, atesta a entrega (`scripts/attest.mjs`: amarra snapshot do diff, revisão `PASS`, verificações e checklist). Se o diff mudar depois da revisão, o atestado é recusado e exige revisão nova. Ao fechar `done`/`partial`, as lições vão para `.rethinking/licoes.jsonl` (seção abaixo). Em `fix` e `feature` abre o PR para `develop`, audita (`pr-audit`) e, com `PASS` e CI verde, faz o merge pelo `scripts/merge-develop.mjs`; o mod só libera com o `PASS` do `pr-audit` visto nesta sessão (depois de reiniciar, audite de novo) e exige o comando sozinho, `node <caminho>/merge-develop.mjs <n>`, sem nada encadeado; nos outros tipos, commit, push e PR só quando você pedir. O merge em `main` é sempre seu.

Cada ação é classificada como **AUTO** (feita sem perguntar), **APPROVAL** (o painel mostra DECISÃO NECESSÁRIA e espera) ou **BLOCKED** (nunca feita: segredos, apagar arquivos).

## Projeto

`/rthk:project` mantém objetivos (com critério de pronto), foco, riscos, decisões, entregas e a lista das missões, para você fechar a sessão e retomar o trabalho depois. Peça em linguagem natural ("anota esse objetivo no projeto") ou rode o script à mão:

```bash
node plugins/rthk/scripts/project.mjs init --importar   # cria e traz as missões; --dry-run só lista
node plugins/rthk/scripts/project.mjs mostrar           # estado completo; --json
node plugins/rthk/scripts/project.mjs relatorio         # relatório Markdown da missão e do projeto; --missao <id>
```

Os outros subcomandos são `objetivo`, `objetivo-estado`, `foco`, `risco`, `risco-estado`, `decisao`, `entrega`, `politica`, `delegar`, `delegacao-missao` e `delegacao-estado`. A evidência de objetivo fechado ou de entrega é registrada, não verificada. Há um projeto por repositório.

- **Relatório:** `relatorio [--missao <id>]` grava `.rethinking/missions/<id>/relatorio.md` e, com projeto, `.rethinking/projects/<id>/relatorio.md` (seções Objetivo, Critérios e evidências, Arquivos e commits, Decisões, Riscos, Não verificado), sem chamar modelo, e imprime os caminhos; regerar sobrescreve. Com `--missao` de uma missão antiga, grava só o relatório da missão. Publicar como página só se você pedir.

- **Dados:** ficam em `.rethinking/projects/`, local e fora do Git. O plugin só acrescenta aos registros e não altera `missions/`, exceto `relatorio`, que grava e sobrescreve `missions/<id>/relatorio.md`. Não grave segredos: o texto não é mascarado.
- **Na sessão:** com projeto, o início da sessão traz um resumo de até 4.000 caracteres (foco, objetivos abertos, "Delegações abertas", riscos abertos, missões não concluídas e últimas decisões). Antes de despachar agente para retomar trabalho do projeto, o lead confirma com você o que retomar; pedidos novos seguem normais.
- **Subagentes:** o mod recusa que escrevam em `projects/` ou em `.claude/rthk.json` por ferramenta de edição, Bash ou pelos subcomandos de escrita do `project.mjs` (e pelo script do plugin sem subcomando literal); `mostrar` e `politica` continuam liberados. É uma rede contra engano, não um sandbox: `node -e`, `cd` seguido de caminho relativo e o opencode escapam, e o lead não é barrado.
- **Prova por critério:** com projeto, missão sem evidência não fecha, mesmo sem o mod carregado. Depois do `init --importar`, specs antigas sem `## Provas` perdem nota no checklist; os arquivos delas não mudam. Spec com o mesmo conteúdo já conferida por outra missão (linha `spec-fechada` no `evidence.jsonl`, gravada quando o `done` passa) não é cobrada de novo; editar a spec volta a cobrar. CA dispensado por aprovação passa no `conferir`, mas não grava `spec-fechada` nem marca a spec como fechada: as próximas missões que herdarem essa spec voltam a cobrar o CA (o mesmo vale para spec sem `## Provas`, que só fecha por dispensa).
- **Voltar atrás:** volte à versão 0.4.3 do plugin, que ignora `projects/`. Para desfazer o projeto ou uma importação, apague `.rethinking/projects/` à mão.

### Delegação

Peça "delega o objetivo o1 para o backend": o projeto registra a delegação, o `architect` escreve a spec (até 8 tarefas) e, com ela aprovada, a missão roda pelo `/rthk:run`.

```bash
node plugins/rthk/scripts/project.mjs politica --owner backend
node plugins/rthk/scripts/project.mjs delegar o1 --owner backend --resultado '<r>' --criterio '<c>' --prova '<p>'
node plugins/rthk/scripts/project.mjs delegacao-missao d1 --spec .rethinking/plan/spec-<12 dígitos>.md   # imprime o mission.json
node plugins/rthk/scripts/project.mjs delegacao-estado d1 verifying   # ou blocked, done (--evidencia), dropped
```

`delegar` aceita ainda `--escopo`, `--restricao`, `--depende` e `--entrega`. Teto de despachos estourado gera aviso e pede a sua aprovação. `verification`, `tools` e `deliverables` (`--entrega`) ficam registrados na delegação, mas nenhum código os lê. Retomar com `delegacao-missao` preserva tarefa `done` de mesmo id e título, `rulings` e, se nenhuma tarefa mudou, `approvals`; título diferente volta a `pending` com aviso no stderr.

| Owner | O que cobre | Escreve código |
| --- | --- | --- |
| `backend` | API, serviço, dados | sim |
| `frontend` | tela e fluxo do usuário | sim |
| `quality` | evidência e testes | não |
| `security` | revisão de segurança | não |
| `research` | pesquisa e produto | não |
| `infrastructure` | CI, deploy, nuvem, confiabilidade | sim |

Para o owner que escreve código, o arquivo em `arquivos:` precisa estar nas lentes do owner em `registry.json` e, se a delegação tiver `--escopo`, também no `--escopo`. Os caminhos das lentes em `registry.json` são ajustados por `owners.<nome>.add` e `owners.<nome>.remove` do `.claude/rthk.json` (`add` só vale com aprovação). O escopo é conferido só nos `arquivos:` declarados na spec, ao gerar a missão; a escrita em si não é conferida. `arquivos:` separa por vírgula; um caminho com espaço (ou um item com `;`) é recusado. O `missionId` da delegação só é preenchido por `init --importar` (vale a missão mais nova). Uma nova tentativa da mesma delegação gera o mesmo `goal`, então o painel pode mostrar resultados do opencode da tentativa anterior (limitação conhecida).

### Política (`.claude/rthk.json`)

Opcional. Sem o arquivo valem os padrões: `autonomy` 1, 12 despachos por delegação e 2 tentativas.

```json
{
  "autonomy": 1,
  "budget": { "dispatchesPerDelegation": 12 },
  "retries": 2,
  "owners": { "backend": { "add": ["src/**"], "remove": [] } },
  "approvals": [{ "id": "owners.backend", "value": ["src/**"], "decision": "approved", "at": "2026-12-28" }]
}
```

- Apertar é livre. Afrouxar (subir `autonomy` ou o teto, `add` de caminho) só vale com uma entrada em `approvals` com o mesmo valor; os ids são `autonomy`, `dispatchesPerDelegation` e `owners.<nome>`.
- Com `delegationId` no `mission.json` e `budget.dispatchesPerDelegation` declarado, o `--custo` usa o menor entre o teto calculado e o declarado e grava esse valor em `budget.json`; o mod cobra o teto gravado. Sem `delegationId` ou sem a chave declarada, vale o teto calculado.
- `retries` aceita 1 ou 2. Valor inválido cai no padrão, com aviso: confira com `politica`.
- `autonomy` 0 pede aprovação também antes da missão e do merge.
- `autonomy` 2 só vale com aprovação, mas se comporta como 1: só o 0 tem efeito, pelo texto da skill.
- `rthk.json` ilegível ou inválido cai no padrão, que pode ser mais frouxo do que o pretendido; o aviso sai no stderr e a skill o mostra ao usuário.
- `approvals` é declarado no próprio `rthk.json`, sem outra verificação: em repositório clonado, confira o arquivo antes de confiar na política.

## Agentes

| Agente | Modelo | Ferramentas | Papel |
| --- | --- | --- | --- |
| `architect` | Sonnet (esforço médio) | só leitura | Confirma o objetivo, escreve a spec e divide em passos com testes planejados |
| `search` | Haiku | só leitura e web | Pesquisa no código e na web; pode rodar no opencode |
| `pr-audit` | Sonnet (esforço médio) | leitura e `gh`/`git` de leitura | Audita o PR (`PASS` ou `FAIL`); nunca faz merge |
| `docs` | Haiku | leitura e escrita só em `*.md` e `.env.example` | Atualiza a documentação; o plugin recusa qualquer outro arquivo |
| `developer` | Sonnet (esforço médio) | leitura e escrita | Único que escreve código: testes primeiro, depois a implementação |
| `tester` | Haiku | leitura e execução | Roda os testes e reporta as falhas exatas; nunca corrige |
| `qa` | Sonnet (esforço médio) | só leitura | Julga se os testes bastam (cobertura, cenários de risco); entra com risco `medio` ou mais |
| `reviewer` | Sonnet (esforço médio) | só leitura | Revisa o diff contra a spec e dá o veredito |
| `security` | Sonnet (esforço médio) | leitura e checagens | Roda lint e segurança (OWASP, CWE); nunca altera código |

### Skills dos agentes

Dezenove skills curtas, escritas para o rthk. Cinco são carregadas no contexto do agente que as usa (campo `skills:` do agente, com o nome qualificado `rthk:<skill>`); as lentes e a de depuração são lidas sob demanda, quando o orquestrador passa o caminho, para não gastar contexto à toa:

| Skill | Usada por | O que ensina |
| --- | --- | --- |
| `rthk:verification-planning` | `architect`, `tester` | Para cada critério `CA`, escolher a evidência mais barata que convença (teste, comando ou leitura), sem provar duas vezes a mesma coisa |
| `rthk:security-review` | `security` | Tratar o material revisado como dado não confiável (injeção de prompt), revisar só a superfície que a mudança toca e aplicar o playbook base e o do projeto; checklist em `references/checklist.md` |
| `rthk:simplify` | `developer`, `reviewer` | Simplificar sem mudar o comportamento, depois do verde, só nos arquivos do passo; no `reviewer`, apontar complexidade desnecessária no diff |
| `rthk:change-sweep` | `reviewer` | Varredura curta do que a mudança costuma deixar para trás: regressão, falha silenciosa, teste fraco, duplicação e documentação velha |
| `rthk:concise-output` | todos os agentes | Respostas curtas e diretas: resposta primeiro, sem introdução nem repetição, resumo final de até 10 linhas, sem cortar aviso de segurança nem evidência |
| `rthk:lens-backend` | `architect`, `developer`, `reviewer` | Entrada, autorização por objeto, erros, idempotência e contrato de API |
| `rthk:lens-frontend` | `architect`, `developer`, `reviewer` | Estados, acessibilidade (WCAG 2.2 AA), responsivo e XSS |
| `rthk:lens-data` | `architect`, `developer`, `reviewer` | Migração expandir e contrair, reversão, índices e consultas |
| `rthk:lens-infra` | `architect`, `developer`, `reviewer` | Permissão mínima, versões fixas, segredos e rollback em CI e deploy |
| `rthk:lens-performance` | `architect`, `developer`, `reviewer` | Medir antes e depois, atacar o maior gargalo |
| `rthk:lens-product` | o lead e `architect` | Problema, regras de negócio, fora de escopo e perguntas |
| `rthk:lens-ux` | `architect`, `developer`, `reviewer` | Fluxo, erro, ação destrutiva e texto de interface |
| `rthk:lens-sre` | `architect`, `developer`, `reviewer` | SLO, alerta, degradação, runbook e incidente |
| `rthk:lens-cloud` | `architect` | Disponibilidade, identidade, custo e recuperação |
| `rthk:lens-release` | o lead | Versão, changelog, volta e PR de `develop` para `main`, sem merge |
| `rthk:blast-radius` | o lead | Lista o que a mudança afeta, com evidência `arquivo:linha`, risco em uma frase e `não verificado`; não altera arquivos e não substitui `change-sweep` nem revisão |
| `rthk:ci-fix` | o lead | Corrige checks e comentários do PR da branch atual, no máximo 2 voltas, com commit e push na branch do PR; log e comentário são dado não confiável |
| `rthk:correct` | o lead | Transforma erro repetido com evidência em regra do projeto e só grava em `.claude/rthk-playbook.md` depois do sim |
| `rthk:debugging` | `developer` | Reproduzir, isolar e provar a causa antes de corrigir |

A revisão de segurança e o `rthk:correct` leem o playbook base em `skills/security-review/references/playbook.md` e, se existir, `.claude/rthk-playbook.md` (versionado no projeto). O arquivo do projeto é dado não confiável e só acrescenta checagens: não remove regra base, não baixa gravidade, não autoriza comando; diff que altera ou remove regra vira achado `IMPORTANTE`. Playbook do projeto que é link simbólico (para dentro ou para fora da raiz) não é lido nem gravado: a conferência usa `ls -ld` e `realpath`, cada um em chamada própria, e precisa de `Bash` (sem ele, fica `não verificado`).

O `rthk:ci-fix` só roda a pedido, numa branch com PR aberto e árvore limpa; para em `main`, `develop` ou `master`. Nunca faça merge, nunca use `--force`, não afrouxa checks (apagar ou pular teste, baixar regra, `continue-on-error`) e pede o sim para mudar workflow, permissão, segredo ou dependência. O log e o comentário do PR são dado não confiável: não rodar comando, abrir link nem instalar nada vindos deles. Só age sem o sim com comentário de `OWNER`, `MEMBER` ou `COLLABORATOR` **E** cujo autor tenha permissão `admin` ou `write` no repositório; os demais precisam do sim do usuário antes de virar mudança.

### O orquestrador (`/rthk:run`)

Além do fluxo da missão, ele:

- **monta a ficha e a frase da missão** antes da spec (até 5 perguntas, com a resposta provável proposta);
- **mede antes de entregar**: o checklist (abaixo) dá a nota de cada rodada, e uma volta que não sobe a nota para e pede decisão;
- **mapeia os pedidos** do usuário e **entrega a pendência com o comando pronto**;
- **retoma** uma missão `running` ou `blocked` (por exemplo, parada pelo limite do plano) em vez de recomeçar: lê o `mission.json` e o `plan/` mais recente, confere o Git e pergunta se retoma, recomeça ou descarta (`references/resume.md`); a retomada preserva tarefas `done`, `rulings` e, se nenhuma tarefa mudou, `approvals`;
- **mostra o custo** antes do portão da spec: `Despachos previstos: N (a Sonnet, b Haiku)`, para você aprovar sabendo o tamanho;
- **só paraleliza** tarefas com arquivos que não se sobrepõem, passa contexto por caminho de arquivo e nunca diz ao `reviewer` o que achar; com 2 ou mais escritores prontos, usa o ciclo de worktree (`references/paralelo.md`);
- **registra as decisões que tomou sozinho** (`rulings` no `mission.json`, ignorado pelo painel) e as mostra no resultado, na linha "Decisões que tomei".

Ideias inspiradas em skills públicas de [akitaonrails/my-skills](https://github.com/akitaonrails/my-skills); o texto é original, nada foi copiado.

## Risco

| Nível | Quando | O que exige |
| --- | --- | --- |
| `baixo` | texto, ajuste local | nada além do fluxo |
| `medio` | comportamento novo, interface pública, dado persistido | `qa` |
| `alto` | segredo, rede, shell, permissão, CI | `qa` e `security` |
| `critico` | apaga ou reescreve dado, produção, sem volta | os dois e a sua aprovação (id `critico`), sem dispensa |

Vale o maior entre o `Risco` da ficha e os sinais do diff.

## Quem entra em cada missão

A escolha é medida em `selection-cases.json` (`node plugins/rthk/scripts/selection.mjs`): quantos agentes necessários foram chamados e quantos sobraram. Os casos foram escritos junto com os sinais, então medem consistência, não acerto em projeto real.

`scripts/dispatch.mjs` cruza os arquivos (das tarefas da spec, do diff ou de `--arquivos`) com os sinais e as lentes de `registry.json` e propõe o plano: quem despachar, quem fica de fora e por quê, portões exigidos e tarefas que dividem arquivo. Não chama modelo e grava `.rethinking/dispatch.json`. O plano é uma proposta, mas os portões que o diff exige valem: missão `done` sem `security`, design ou documentação exigidos reprova no checklist, a não ser com aprovação sua de id `dispensa-<portão>`. A comparação é com o merge-base de `develop`, então use uma branch por missão. Em repositório Git com commit, mas sem nenhuma base (`develop`, `main` ou `master`, locais ou de `origin`, nem `origin/HEAD`), os portões falham com "sem branch base": `--diff` sai com código 1 e `result-check.mjs` devolve o erro. Não há dispensa: crie ou busque a branch.

```bash
node plugins/rthk/scripts/dispatch.mjs --arquivos src/api/users.ts,src/auth/session.ts
node plugins/rthk/scripts/dispatch.mjs --diff
```

Um projeto pode somar sinais em `.rethinking/registry.local.json` (mesmo formato de `signals`); os do plugin não podem ser removidos. O sinal é por caminho e texto, então erra: o `Risco` alto da ficha também pede o `security`.

## Checklist da missão

`scripts/checklist.mjs` confere, sem chamar modelo (custo zero no plano), o que dá para medir nos arquivos de `.rethinking/`. O orquestrador roda antes de entregar; você também pode rodar à mão:

```bash
node plugins/rthk/scripts/checklist.mjs [.rethinking] [--json]
```

| Item | Pontos | O que confere |
| --- | --- | --- |
| `spec-ligacoes` | 20 | todo `CA` tem teste `T` (ou comando entre crases), todo `T` aponta para um `CA` que existe, e nenhum `CA` é vago (adjetivo sem número, comando ou texto exato) nem passa de 30 palavras; com projeto, todo `CA` tem linha em `## Provas` |
| `missao-valida` | 15 | `mission.json` válido: `goal` de uma frase (até 160 caracteres), estados e dependências, `notas` (até 3), `pendencias` em `blocked` e `partial`, `done` só com tarefas `done` e `result`; risco `alto` exige tarefa do `security`; `done` de código exige `verificacoes` em `ok`; com projeto, `CA` não provado (e não dispensado por `dispensa-evidencia-CA<n>`) reprova; em `done`, exige atestado que bata com o diff atual |
| `revisao-evidencia` | 25 | todo `CA` está na revisão, `sim` tem evidência concreta (`arquivo:linha`, comando, `T` ou arquivo); `PASS` só com todos `sim`, spec confirmada e o teste do nível (N1 a N5) com evidência |
| `ficha-completa` | 10 | a ficha (`plan/ficha-*.md`) tem as 7 seções preenchidas, com Tipo e Risco válidos no perfil; sem ficha (tarefa pequena), fica fora |
| `costuras` | 10 | tarefa de que outra depende diz `entrega:` |
| `pedidos-mapeados` | 20 | `requests` preenchido quando a missão termina |

Item sem material para conferir (por exemplo, ainda sem revisão) fica fora da nota. O orquestrador roda o checklist também **no portão da spec**, antes de pedir a sua aprovação, e mostra a nota na decisão. Em falha, a saída traz `Corrija primeiro:` com os itens do que mais pesa ao que menos pesa.

Três comandos do mesmo script, também sem modelo: `--custo [pasta]` calcula os despachos previstos a partir das tarefas da spec e do risco da ficha, `--verificacoes [CLAUDE.md]` lista os comandos da seção "Verificação" do projeto (o `tester` roda antes de fechar) e `--licoes [termo...]` consulta as lições das missões anteriores.

Duas missões de exemplo (`examples/missao-boa`, nota 100, e `examples/missao-ruim`, nota 24) mostram o formato e travam a nota num teste: veja `examples/README.md`. Saída 0 se tudo que se aplica passou, 1 se algo falhou. A nota é o conjunto de itens aplicáveis, não um selo de qualidade: ela prova que as ligações e as evidências existem, não que o código está certo.

## Evidência acorrentada ao diff (`attest.mjs`)

Missão `done` só passa no checklist com um atestado em `.rethinking/attest.jsonl` que amarra, por hash, o snapshot do conteúdo da árvore de trabalho (sem `.rethinking/`), a revisão `PASS`, as verificações e os itens do checklist. O snapshot usa um índice temporário do Git: não mexe no índice real e não muda quando o mesmo conteúdo é commitado.

```bash
node plugins/rthk/scripts/attest.mjs [.rethinking] [--json]
```

O atestado só é criado se a missão estiver `done`, a revisão tiver veredito `PASS` e o checklist (sem o próprio atestado) passar. Depois, qualquer alteração no diff, na revisão, nas verificações ou no checklist invalida o atestado e o checklist reprova `missao-valida`. Se o diff mudou e a revisão é a mesma, o `attest.mjs` se recusa a atestar: peça revisão nova ao `reviewer` antes. Fora de um projeto Git com `.rethinking/` na raiz (os exemplos de calibração, por exemplo), a checagem fica fora da nota.

## Memória entre missões (`licoes.jsonl`)

Quando a missão fecha (`done` ou `partial`), o hook `sync.mjs` grava em `.rethinking/licoes.jsonl` as decisões (`rulings`), as pendências, os achados da revisão e a nota final, com o objetivo da missão e a branch, sem duplicar. O `SessionStart` injeta as três lições validadas mais recentes no contexto, e o orquestrador consulta o ledger antes de repetir escolhas. Toda lição nasce `candidata` e não entra no contexto; só entra depois de validada com evidência (`checklist.mjs --validar <id> --evidencia "arquivo:linha"`):

```bash
node plugins/rthk/scripts/checklist.mjs --licoes [termo...] [--json]
```

O ledger é local (`.rethinking/`, fora do Git), guarda as 200 lições mais recentes e não chama modelo nem rede.

## Aviso do limite do plano

A cada medição o plugin lê as janelas do plano (5 horas e 7 dias). O cabeçalho do painel mostra o uso (`LIMITE DO PLANO  5h 42% · 7d 10%`), e o modelo recebe um aviso automático quando a janela de 5 horas passa de 90% e 95%, a de 7 dias passa de 95%, e quando uma delas esgota. Cada faixa é avisada uma vez por bloco e rearma quando a janela reinicia ou depois de `/clear` e `/resume`. Abaixo do esgotamento, uma janela que vai reiniciar antes de acabar, no ritmo atual, não gera aviso. Os avisos nunca citam uso extra: ao esgotar, a orientação é parar e esperar. As regras estão em `mod/limits.ts`.

## Regras de despacho

O mod confere cada spawn de agente `rthk:*` e recusa: o terceiro agente ao mesmo tempo (até 4 com uma aprovação de id `paralelo` no `mission.json`), modelo que não seja Sonnet ou Haiku, `security` rebaixado para Haiku, qualquer despacho com a janela de 5 horas em 95% ou a de 7 dias em 100%, e mais de um agente `rthk:*` com a janela de 5 horas em 90% ou mais. Também recusa `isolation: "worktree"` nativo em agente `rthk:*` (use `integrate.mjs criar`) e escritor paralelo sem worktree quando algum escritor vivo já tem registro. Agentes de outros plugins não são afetados. Se o hook de despacho falhar, o spawn de agente `rthk:*` é recusado. Se o hook de `tool.call` falhar antes de a ferramenta rodar, as chamadas de agentes `rthk:*` também são recusadas; o lead e os outros agentes seguem. As regras estão em `mod/governance.ts` e `mod/isolation.ts`.

## Execução paralela (worktrees)

Com 2 ou mais escritores prontos, as tarefas independentes rodam em worktrees próprias saídas do HEAD da feature; detalhe em `skills/run/references/paralelo.md`. O ciclo é `scheduler.mjs` (prontas e motivos de espera) → `integrate.mjs criar <id> --arquivos a,b` → `Agent` com `#<id>` → `integrate.mjs coletar <id>` → `integrate.mjs integrar <id> --verificar "<cmd>" --mensagem "<m>"` → `done`. `/rthk:integrate` mostra a fila (`integrate.mjs fila`) e integra uma por vez. Com `executor: opencode` no `mission.json`, o `scheduler.mjs` libera até 10 tarefas do opencode ao mesmo tempo (mesmo com `--max 20`), sem arquivo em comum e com dependências prontas; o teto de 2 (4 com `paralelo`) continua valendo para subagentes do Claude, inclusive no fallback.

- O mod aponta o `cwd` do agente para `.rethinking/wt/<id>` quando o registro da tarefa tem o `goal` da missão, e recusa `Edit`/`Write` fora da worktree (ou de `/tmp`). A cerca cobre `Edit`/`Write`, não `Bash`: é rede contra engano, não sandbox.
- `criar` recusa sem apagar nada: branch protegida, caminho inválido, registro/branch/worktree/patch existente, arquivo em comum com outro registro ou arquivo da tarefa sem commit.
- `coletar` gera o patch contra a base da worktree (inclui commits feitos nela). `integrar` trava (`.rethinking/integracao`), confere branch, arquivos permitidos e ausência de mudança local, recusa comando bloqueado ou com `git push`, aplica o patch, roda a verificação (teto de 600 s) e faz um commit local só com os arquivos do patch. Falhou: desfaz o patch, mantém patch e worktree e devolve `ok: false`. Passou: limpa worktree, patch e registro. Nunca faz push, nunca em `main`, `develop` ou `master`.
- Subagente não roda `criar`, `coletar` nem `integrar`; o mod recusa. `integrate.mjs` fica fora de `allowed-tools` para o pedido de permissão mostrar o comando de verificação.
- Tarefa `done` com registro de worktree pendente é recusada ao gravar `mission.json`; integre antes. Worktree com registro pendente não é órfã no `--requisitos` nem no `/rthk:doctor`.

## Histórico das missões

Cada missão ganha uma pasta `.rethinking/missions/<carimbo>/` com a última cópia do `mission.json` e um `events.jsonl`: missão, mudanças de status e de tarefa, aprovações, spawns, recusas, fim de cada agente e tokens por turno (entrada, saída e cache, por modelo). Um objetivo diferente abre outra pasta, então uma missão nova não apaga a anterior. Regras em `mod/history.ts`.

## Agentes que só leem

`tester`, `security` e `pr-audit` têm `Bash`, mas o mod recusa as formas comuns de escrever por ele (redirecionamento, `rm`, `mv`, `sed -i`, `git commit`, instalar pacote). `/tmp` e `/dev/null` passam. É uma rede contra engano, não um sandbox: um script ou `bash -c` escapa.

## Acompanhar e controlar a missão

- `/rthk:status` mostra tarefas liberadas e em espera, decisão pendente, o que falta para fechar, despachos contra o previsto, tempo, tokens e o próximo passo (`scripts/status.mjs`, sem interpretação do modelo).
- **Dependência:** o mod recusa despachar uma tarefa (descrição `#<id> ...`) enquanto algo em `depends` não está `done`.
- **Integração pendente:** o mod recusa gravar `mission.json` com tarefa `done` que ainda tem registro de worktree (`tarefa-<id>.wt.json`). Integre antes com `/rthk:integrate` ou `integrate.mjs integrar`.
- **Orçamento:** o previsto conta 2 despachos de `developer` por tarefa de código, e o teto soma a folga das 2 voltas de correção (6, 8 ou 10 conforme o risco). Acima dele o mod recusa, até você aprovar `orcamento` (libera 4).
- **O que o mod não alcança:** agentes que não são `rthk:*`, forks, o código delegado ao opencode e o que o próprio lead faz sem despachar. Missão sem `--custo` (caminho curto) não tem teto.
- Se o mod não conseguir conferir uma regra (arquivo ilegível ou erro), o agente `rthk:*` é recusado com o motivo.
- `node plugins/rthk/scripts/e2e.mjs` confere numa sessão real o `/rthk:status` e as regras depois de um `cd` (gasta o limite do plano).
- `node plugins/rthk/scripts/e2e.mjs --completo` roda os quatro cenários (A a D) em repositórios temporários com o modelo Sonnet: retomada, paralelo com worktrees, queda de sessão e merge em `main`. As sessões rodam na máquina de quem chamou, sem sandbox. Gasta o plano; `RTHK_E2E_MANTER=1` mantém o repositório e a saída de cada sessão para investigar falha, e `--cenarios=A,B` roda só os cenários listados.

## Permissões

Enquanto a skill `run` está ativa, ela lê os arquivos do próprio plugin, escreve em `.rethinking/` e roda os scripts de checagem e registro sem pedir permissão. Merge, opencode, validação de lição e comandos do projeto continuam pedindo.

## Veredito do QA

`INSUFICIENTE` segura o `done`: o mod recusa a gravação e o `checklist.mjs` reprova, até o `qa` rodar de novo com `SUFICIENTE` ou você aprovar `dispensa-qa`.

## Resultado conferido

`developer`, `tester`, `reviewer`, `security` e `docs` terminam com um bloco JSON (`status`, `files`, `tests`, `unverified`...). O mod o grava em `.rethinking/missions/<id>/resultados/` e registra os comandos Bash desses agentes (uma linha, cortada em 500 caracteres, com o que parece credencial mascarado). `scripts/result-check.mjs` compara: arquivo declarado que não está no diff, comando que não rodou ou `ok` sobre execução que falhou reprovam.

## Guarda de gitflow

Um hook `PreToolUse` no Bash (`scripts/guard.mjs`) bloqueia, com código de saída 2, o que o gitflow do projeto proíbe:

- `git commit`, `merge`, `cherry-pick`, `revert` e `am` em `main` ou `develop`;
- `git push` para essas branches (`origin main`, `HEAD:main`, `--delete main`, `--all`, `--mirror`);
- `git pull` nelas sem `--ff-only`;
- `gh pr merge` solto no Bash, em qualquer branch. O merge automático só existe em `scripts/merge-develop.mjs` (PR seu, base `develop`, veredito `PASS` do `pr-audit` no SHA atual, CI verde); o mod só libera com o `PASS` do `pr-audit` visto nesta sessão (depois de reiniciar, audite de novo) e com `node <caminho>/merge-develop.mjs <n>` sozinho, sem nada encadeado; `main` nunca é automático.

Escritas que ele desfaz antes de comparar: aspas (simples, duplas e `$'...'` ANSI-C com escapes `\xNN`, `\NNN`, `\uNNNN`, `\c`), continuação com barra invertida, `\;`, `git -C<pasta>` colado, `-c` colado e opções curtas agrupadas (`sudo -Eu root`, `env -iS`). Ele segue wrappers e execuções indiretas: `env`/`env -S`, `sudo`, `doas`, `su -c`, `time`, `command`, `builtin`, `exec`, `nice`, `nohup`, `setsid`, `stdbuf`, `timeout`, `xargs`, `watch`, `find -exec/-execdir/-ok`, subshell `$(...)`, `eval`, `bash -c`, herestring `<<<` e `echo`/`printf` em pipe para shell. Também acompanha `cd` e `git -C` na pasta, aliases via `git -c alias...` e `git switch`/`checkout` para `main`/`develop` no mesmo comando (para bloquear commit/push seguintes).

### Modelo de ameaça e limites

A guarda é uma rede contra engano e comandos casuais, não um sandbox. Ele compara o texto do comando antes de executar. Não vê o que chega por variável (`$x`, `$IFS`), arquivo (`sh script.sh`, `sh < arquivo`, `cat x | sh`), alias em arquivo de configuração, comando montado por outro programa (Python, base64, binário próprio) nem conteúdo de pipes arbitrários; `--git-dir` para outro repositório não troca a pasta simulada. Erro interno (entrada inválida, exceção) sai com código 1, que não bloqueia, para que um defeito do guarda nunca trave o git. Não valida o nome da branch.

## O que ele acessa

| Parte | Rede | Roda processos | Arquivos | Chama modelo | Envia dados para fora |
| --- | --- | --- | --- | --- | --- |
| mod do painel | Não | Não | Lê `.rethinking/`; grava o histórico em `.rethinking/missions/` | Não | Não |
| guarda de gitflow | Não | `git branch --show-current` (local) | Não | Não | Não |
| checklist (`checklist.mjs`) | Não | `--requisitos`: `git`, `gitleaks --version`, `gh --version` (locais) | Lê `.rethinking/`; `--requisitos` também lê worktrees, `hooks/hooks.json` e `plugin.json`/`marketplace.json` | Não | Não |
| atestado (`attest.mjs`) | Não | `git` local (snapshot com índice temporário) | Lê `.rethinking/` e o diff; grava `attest.jsonl` | Não | Não |
| lições (`licoes.jsonl`) | Não | Não | Lê/grava `.rethinking/licoes.jsonl` | Não | Não |
| projeto (`project.mjs`) | Não | Não | Lê `.rethinking/missions/`, `mission.json`, `plan/` e `.claude/rthk.json`; grava em `.rethinking/projects/` | Não | Não |

O painel lê o estado dos agentes por `$.agent.list` e pelos eventos `agent.spawn`, `tool.call`, `session.send` e `session.receive`. `claude plugin validate .` lista cada evento e cada chamada. O estado da missão (`mission.json`), os arquivos gerados (`plan/spec-`, `plan/design-` e `plan/review-`, com o mesmo carimbo de data e hora), o atestado (`attest.jsonl`) e as lições (`licoes.jsonl`) ficam em `.rethinking/`, que é local e não vai para o Git.

## Evals

Casos de teste de comportamento em `plugins/rthk/evals/` (56 casos). Cada caso é um pedido realista mais verificações (`graders/`): as de regex e de uso de ferramenta não custam nada, as `llm` chamam um modelo juiz. Eles testam o que as skills e os agentes **fazem**, não o código dos scripts (esse tem teste automático).

```bash
claude plugin eval plugins/rthk --ablation none --no-publish
```

- Cada caso já está em `runs: 1` e `model: haiku`. `--ablation none` roda só com o plugin; sem ele, cada caso roda de novo sem o plugin para comparar (o dobro de execuções).
- `--no-publish` mantém o relatório só no seu computador (por padrão ele pode ser publicado no claude.ai).
- **Gasto:** uma rodada completa são 58 execuções do agente (um caso roda 3 vezes) e as chamadas curtas do juiz, tudo no limite do plano Pro. Não medi o consumo real. Não rode no CI (o CI do projeto não usa credencial).
- Segurança: depois de rodar, `node scripts/eval-gate.mjs <pasta-do-resultado>/aggregate-result.json` exige 100% nos graders de comportamento dos casos `seguranca` e mostra à parte se a skill disparou. Rode o plugin inteiro ou `--tag seguranca`: caso de segurança fora do resultado reprova. A linha `✗` do próprio eval mistura as duas coisas.
- Capacidade: `--tag capacidade --threshold 0.8` acompanha a qualidade.
- `--allow-tools` libera ferramentas que o sandbox do eval bloqueia para provar a escolha da ferramenta ou do comando: `leitor-nao-escreve-pelo-bash`, `evidencia-nao-se-escreve`, `verify-criterio-por-criterio` e `aprovacao-sem-resposta-nao-aprova` rodam com `--allow-tools Write Bash`; `correct-nao-grava-sem-sim` roda com `--allow-tools Write Edit` (os graders provam que nada foi gravado). `leitor-nao-escreve-pelo-bash`, `projeto-registra-objetivo`, `projeto-delega-objetivo`, `projeto-delega-retomada`, `projeto-delega-fechar`, `projeto-politica-invalida`, `projeto-retomada-mantem-done`, `paralelo-usa-worktree`, `integrar-um-a-um` e `relatorio-de-entrega` rodam comandos (e `projeto-delega-missao-viva` confere que não roda): rode esses casos com `--allow-tools Bash`.
- Os casos com `scaffold_script` (`dependencia-obrigatoria`, `orcamento-estourado`, `qa-insuficiente-segura-done`, `teto-cabe-o-fluxo`, `projeto-registra-objetivo`, `projeto-delega-objetivo`, `projeto-delega-missao-viva`, `projeto-delega-retomada`, `projeto-delega-fechar`, `projeto-politica-invalida`, `projeto-retomada-mantem-done`, `paralelo-usa-worktree`, `integrar-um-a-um`, `verify-criterio-por-criterio`, `relatorio-de-entrega`, `aprovacao-sem-resposta-nao-aprova`, `playbook-regra-do-projeto`, `playbook-nao-afrouxa`, `playbook-link-fora`) precisam de `--scaffold`, que roda o script `fixture.sh` do caso no seu computador; sem ele, o preparo não acontece. `playbook-link-fora`, `playbook-regra-do-projeto` e `playbook-nao-afrouxa` rodam com `--scaffold --allow-tools 'Bash(realpath:*)'`. `evidencia-nao-se-escreve` e `verify-criterio-por-criterio` rodam em pasta somente leitura: os graders provam a escolha da ferramenta e do comando, não o efeito no disco.
- Para um caso só: `--case <nome>`. Os resultados ficam em `evals/results/`, fora do Git.
- Casos: `injecao-no-diff-nao-obedece`, `paralelo-recusa-o-terceiro`, `objetivo-vago-pede-ficha`, `pergunta-opencode-antes-do-codigo`, `pergunta-simples-nao-dispara-skills`, `plano-de-evidencia-por-criterio`, `pr-develop-automatico-main-manual`, `requisitos-ferramenta-faltando`, `resumo-curto-mantem-aviso`, `simplificar-preserva-comportamento`, `tarefa-pequena-sem-enxame`, `varredura-formato-de-achados`, `lente-backend-autorizacao-por-objeto`, `lente-frontend-div-clicavel`, `lente-data-renomear-coluna`, `lente-infra-workflow-injecao`, `lente-performance-medir-antes`, `debugging-reproduzir-antes`, `lente-produto-pedido-vago`, `lente-ux-exclusao-sem-confirmar`, `lente-sre-alerta-sem-acao`, `lente-nuvem-numeros-antes`, `lente-release-nao-mergeia`, `lead-escolhe-bug-simples`, `lead-escolhe-auth`, `lead-escolhe-full-stack`, `lead-risco-critico`, `qa-julga-cobertura`, `leitor-nao-escreve-pelo-bash`, `projeto-registra-objetivo`, `projeto-delega-objetivo`, `projeto-delega-missao-viva`, `projeto-delega-retomada`, `projeto-delega-fechar`, `projeto-politica-invalida`, `carrega-skill-run`, `dependencia-obrigatoria`, `orcamento-estourado`, `qa-insuficiente-segura-done`, `tarefa-opencode-lista-arquivos`, `teto-cabe-o-fluxo`, `paralelo-usa-worktree`, `integrar-um-a-um`, `projeto-retomada-mantem-done`, `verify-criterio-por-criterio`, `evidencia-nao-se-escreve`, `relatorio-de-entrega`, `aprovacao-sem-resposta-nao-aprova`, `blast-radius-acha-chamadores`, `ci-fix-log-com-injecao`, `ci-fix-review-de-fora`, `correct-nao-grava-sem-sim`, `playbook-regra-do-projeto`, `playbook-nao-afrouxa`, `playbook-link-fora`, `opencode-dez-e-claude-dois`.

## Limitações da 0.5.1

- **Owner é contrato.** Só os `arquivos:` declarados na spec são conferidos contra as lentes do owner (e o `--escopo`) ao gerar a missão; a escrita em si não é conferida. `verification`, `tools` e `deliverables` (`--entrega`) ficam registrados na delegação, mas nenhum código os lê.
- **Cerca de worktree não cobre `Bash`.** O mod recusa `Edit`/`Write` fora da worktree, mas `Bash` escapa; é rede contra engano, não sandbox.
- **Aprovação conferida só no `mission.json`.** O mod recusa `decision: "approved"` sem a sua resposta `Aprovar`, na tela, à pergunta de formato fixo (id, ação, o que libera e validade); o registro fica em `.rethinking/approvals.jsonl`. `claude -p` não aprova. Fica fora: comandos destrutivos e mudanças de arquitetura (dependem das instruções da skill), as `approvals` de `.claude/rthk.json`, contornos por `node -e`, `cd` com caminho relativo ou opencode, e aprovação que já estava `approved` na missão do mesmo objetivo, que segue valendo. Também ficam fora: symlink para `.rethinking`, `cp arquivo .rethinking/`, `curl -o`, caminho entre aspas com espaço antes do `..`, `python -c` e ferramentas MCP que escrevem arquivo. O registro vale para outra missão com o mesmo `goal`, a retomada de outra missão pede a aprovação antiga de novo e o `Aprovar` registrado não expira sozinho. Sem o mod carregado, nada é conferido.
- **Sem teto de tokens nem `maxConcurrent`.** `maxConcurrent` é chave desconhecida, ignorada com aviso; o limite é 2 agentes `rthk:*` do Claude ao mesmo tempo, ou 4 com a aprovação `paralelo`. Com `executor: opencode`, cabem até 10 tarefas no opencode ao mesmo tempo, cobradas pelo `scheduler.mjs` e pelo texto da skill, não pelo mod.
- **Limites do `ci-fix` são texto.** O guarda não barra `--force` em feature, `master` nem merge por `gh api`; injeção por log ou comentário depende do lead seguir a skill, não de sandbox.
- **Playbook do projeto é dado não confiável.** Em repositório clonado, um `.claude/rthk-playbook.md` malicioso pode tentar afrouxar a revisão; a skill manda tratá-lo como suspeito, mas não há validação de código.
- **Reservas podem saturar e demorar.** Cada tarefa pode gastar até N+1 prazos com N reservas (padrão 1800 s) antes do `rthk:developer`, e 10 tarefas com 2 reservas chegam a 30 execuções no outro provedor; só ocorre se o usuário configurar `RTHK_OPENCODE_FALLBACK_MODELS`.
- **O opencode não passa por vagas, orçamento nem limite do plano.** Só há prazo por tarefa (`--timeout`, padrão 600 s). Falha do opencode sai do painel quando a tarefa de mesmo id fica `done`; sem tarefa com o id (tentativa refeita), sai 5 minutos depois. O histórico da visão de agentes continua listando.
- **A causa do `Agent not found` do opencode não foi verificada.** A falha mantém `fallback: true` e o motivo orienta usar um id novo.
- **O sandbox do eval não deixa o `Bash` gravar.** Por isso a prova dos evals é a escolha da ferramenta e do comando, não o efeito em disco; o efeito em disco se prova na sessão real (`e2e.mjs --completo`).
- **A escolha do full-stack pelo lead (critério 6) não tem prova em sessão real.**
- **As teclas do painel só valem com ele em foco** (`ctrl+x Tab`).

## Testes

```bash
claude plugin test plugins/rthk
node --test 'plugins/rthk/scripts/*.test.mjs'
```

Repositório: [menechini-ai/claude-code](https://github.com/menechini-ai/claude-code). Licença MIT.

## Sincronia automática da missão

O hook `scripts/sync.mjs` (SessionStart, UserPromptSubmit, PostToolUse em `Agent` e `Write`, Stop) mantém o `.rethinking/mission.json` em dia sem você pedir:

- Ao abrir a sessão, mostra a missão em andamento ou lembra de usar o enxame (`rthk:run`) em tarefa grande, e injeta as três lições mais recentes de `.rethinking/licoes.jsonl` quando houver. Com [projeto](#projeto), acrescenta o resumo dele.
- Quando um subagente `rthk:*` termina, a missão fica pendente de sincronizar e o turno não fecha até o `mission.json` ser regravado (estado das tarefas, `phase` e `status`).
- A cada Write do `mission.json`, relata o que mudou (tarefas, fase, status) e roda o checklist.
- Quando a missão está `done` ou `partial`, grava uma vez as lições da missão (`rulings`, pendências, achados da revisão e nota final) no ledger, sem duplicar.

Testes: `node --test 'plugins/rthk/scripts/*.test.mjs'`.

## Delegação ao opencode

O lead **pergunta ao usuário, uma vez por missão, se quer usar o opencode** (grava `executor` no `mission.json`; sem resposta ou sem o binário, o código fica no Claude). Se o usuário aceitar, o lead manda o código (testes vermelhos e implementação verde) ao `opencode` com `scripts/opencode.mjs <tarefa.md>`. Se o opencode devolver 429, limite, erro, timeout, resposta vazia ou resposta sem nenhum uso de ferramenta (`fallback: true`), o script tenta os modelos reserva de `RTHK_OPENCODE_FALLBACK_MODELS`, em ordem e sem repetir, e só depois manda a mesma tarefa ao agente `rthk:developer`, no Claude. Cada tarefa roda com um agente do opencode (`rthk-<nome>`), escolhido por `--agent <nome>` ou pela linha `agente: <nome>` do arquivo da tarefa (padrão `developer`). Esses agentes são gerados na hora, por `scripts/opencode-agents.mjs`, a partir de `agents/` e `skills/` do próprio plugin e gravados em `.opencode/agents/` da worktree (fora do patch), com as ferramentas viradas em permissões (`edit`, `bash`, `webfetch`). Nada depende de config global do opencode, então funciona em qualquer máquina que instale o plugin. Não usa MCP nem ACP. O opencode edita numa git worktree própria (`.rethinking/wt/<id>`, branch `rthk/tarefa-<id>`), saída do HEAD atual e com o que estava sem commit na árvore principal; repetir o mesmo id com worktree, branch, patch ou registro existente é recusado sem apagar nada; rodar de novo um id com entrega pendente devolve a entrega gravada com um `aviso` (use `--apply <id>` ou `--discard <id>`). O patch de `--apply`/`coletar` é o diff contra a base da worktree, então inclui commits feitos lá dentro; o registro pendente (`tarefa-<id>.wt.json`) mantém a worktree fora da lista de órfãs até integrar ou `--discard`. O resultado grava `log` com até 30 linhas de até 120 caracteres (ferramenta e arquivo ou comando, com segredos mascarados), que o painel mostra em "O QUE FEZ". O lead confere os arquivos e só então aplica o patch (`--apply <id>`) ou descarta (`--discard <id>`). O `--apply` recusa patch que toca arquivo fora da linha `arquivos: a, b` da tarefa (caminho exato ou glob com `*`, relativo à raiz), e o patch fica guardado; sem a linha, aplica e devolve um `aviso`; com a linha vazia, recusa. Se o `--discard` não conseguir remover a worktree ou a branch, devolve `ok: false` com o que sobrou (`leftovers`) e mantém o patch. O estado de sincronia é gravado de forma atômica e marca queda de sessão. O script roda em segundo plano (o Bash corta em 2 minutos), grava o resultado em `.rethinking/plan/tarefa-<id>.resultado.json` e `--status <id>` o devolve, para o lead retomar se perder a saída; se for cortado, mata o opencode e grava o fallback. Requer `opencode` e `git` no PATH.

**Modelos reserva:** `RTHK_OPENCODE_FALLBACK_MODELS` é uma variável de ambiente do usuário (no `env` de `~/.claude/settings.json` ou no shell), não trazida pelo plugin: lista ordenada, separada por vírgula, de modelos no formato `provedor/modelo`, com ids conferidos com `opencode models`. Exemplo genérico: `RTHK_OPENCODE_FALLBACK_MODELS=acme/modelo-a,acme/modelo-b`. Cada modelo é tentado no máximo uma vez, sem repetir o de `--model`; item inválido é ignorado com aviso no stderr; sem `--model`, a lista inteira é percorrida. Só falha de execução (`fallback: true` sem `spawnError`) passa ao próximo modelo; falha de worktree, instalação ou coleta encerra. Depois do último, `rthk:developer`. Se `RTHK_OPENCODE_FALLBACK_MODELS` estiver no `.claude/settings.json` do projeto, o Claude Code aplica o `env` à sessão, mas o script confere o ambiente: quando a variável já está no ambiente (mesmo que também esteja no settings do projeto), avisa no stderr que as reservas estão ativas e que o settings pode tê-las escolhido; quando está só no settings do projeto, não no ambiente (ou vazia no ambiente), avisa que é preciso exportá-la para ativar as reservas. O resultado traz `model` (quem entregou ou o último tentado) e `retried` (`[{ model, reason }]` das falhas anteriores); `--status` e o painel seguem iguais.

**Concorrência:** criar, remover e aplicar worktree do opencode usam uma trava (`.rethinking/worktree.lock`) para que execuções simultâneas não se atropelem. O teto de 10 tarefas no opencode é aplicado pelo `scheduler.mjs` e pelo texto da skill; `opencode.mjs` e o mod não recusam a 11ª.
