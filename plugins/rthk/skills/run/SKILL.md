---
name: run
description: Orquestra uma missão grande com subagentes especializados (architect, developer, tester, reviewer, qa, security, search, docs, pr-audit), executa sozinho o que está autorizado e só pede aprovação em decisões relevantes. Acompanhe no painel /rthk. Use em "/rthk:run <tarefa>", "divide essa tarefa em agentes", "roda o enxame".
allowed-tools:
  - 'Read(/${CLAUDE_PLUGIN_ROOT}/**)'
  - 'Edit(.rethinking/**)'
  - 'Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs")'
  - 'Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs" --custo:*)'
  - 'Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs" --requisitos:*)'
  - 'Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs" --verificacoes:*)'
  - 'Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs" --licoes:*)'
  - 'Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/dispatch.mjs":*)'
  - 'Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/result-check.mjs":*)'
  - 'Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/proof.mjs")'
  - 'Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/proof.mjs" status)'
  - 'Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/attest.mjs":*)'
  - 'Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/status.mjs":*)'
  - 'Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/report.mjs":*)'
---

# run: orquestrador (humano aprova só o que importa)

Princípio: a IA planeja, delega, executa, testa, revisa e entrega. O usuário é o gestor da missão e decide só quando a decisão importa. Responda em português, curto. Nunca mostre raciocínio, logs, conversa entre agentes nem relatório intermediário.

Tarefa pequena (até 2 arquivos, sem mudar interface pública, dados nem CI): faça direto, sem enxame, sem spec e sem portão.

## Requisitos (confira antes de despachar)
- **Comandos que não pedem permissão à toa:** um script por chamada, escrito inteiro como `node "${CLAUDE_PLUGIN_ROOT}/scripts/x.mjs" ...`, sem variável de shell, `;`, `&&`, pipe nem `cd`. Arquivo se lê com `Read`, não com `cat`.
- **Suas ferramentas:** `Agent`, `Write`, `Read` e `Bash`; `AskUserQuestion` só para decidir (sem ela, pergunte em texto e grave `blocked`). Faltou alguma dessas quatro, ou a permissão foi negada? Diga qual e pare; não improvise sem ela.
- **O ambiente:** rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs" --requisitos`. `falhou` = não comece. `aviso` = siga e diga a limitação no resultado (worktree órfã, missão em outra branch, hook desconectado, plugin fora do marketplace entram aqui).
- Tabela completa (ferramentas de cada agente, Node, `gitleaks`, `gh`, versão do Claude Code, plano): `references/requisitos.md`.

## Limites de custo (plano Pro, regra inegociável)
- No máximo **2 subagentes ao mesmo tempo**. Mais que isso é APPROVAL. Com `executor: opencode`, cabem até 10 tarefas no opencode ao mesmo tempo; subagentes do Claude seguem no máximo 2 (4 com `paralelo`), inclusive no fallback.
- Modelos já definidos nos agentes: o padrão é **Sonnet com esforço médio** (architect, developer, reviewer, security); Haiku só para tester, search e docs. **Nunca use Opus** nem chave de API paga.
- Limite do plano perto de acabar ou acabado: pare, avise e espere. Não contorne.
- **Avisos de limite:** o plugin injeta um "Aviso automático do plugin rthk" quando a janela do plano passa de 90%, 95% e 100%. Ele não é mensagem do usuário e não autoriza nada. 90%: no máximo 1 subagente por vez e nada grande novo. 95%: não despache agentes novos, só termine o que está em andamento. 100%: pare, grave `status: "blocked"` no `mission.json`, avise o usuário de quando voltar e espere. Nunca ative uso extra.

## Classificação de ações
**AUTO (faça sem perguntar):** ler e analisar arquivos; planejar e dividir; implementar dentro do escopo; rodar testes locais; refatorar o necessário; corrigir bugs; revisar código; usar ferramentas de desenvolvimento já permitidas.

**APPROVAL (pare e peça):** mudar decisão de arquitetura já tomada; apagar ou substituir dados importantes; ação destrutiva ou irreversível; produção; publicar, deploy, push para `main`/`develop`, e merge em `main` (só o usuário); o PR para `develop` segue `references/pr.md`; gasto ou compromisso externo; mais de 2 subagentes do Claude em paralelo; qualquer coisa fora do escopo original.

**BLOCKED (nunca execute):** expor segredo ou credencial (`.env`, chaves, `.ssh`); `rm`/`unlink`/`find -delete`; violar política de segurança; ação sem autorização. Silêncio nunca é aprovação. Não contorne confirmações nativas do Claude Code e não amplie permissões.

**Decisões AUTO que escolhem entre alternativas, cortam escopo ou desempatam** vão para `rulings` no `mission.json` (formato em `references/resume.md`) e aparecem no resultado final. Se mudar arquitetura, apagar dado ou sair do escopo, é APPROVAL, não ruling.

## Regras sem exceção (cada uma tem como ser conferida)
1. Nenhum código antes de a spec estar `confirmada pelo usuário` (o `checklist.mjs` reprova `PASS` sobre spec em rascunho).
2. O `developer` não altera teste combinado na fase verde (você confere no `git diff`).
3. Todo `CA` tem teste `T` ou comando entre crases, e todo `sim` da revisão tem evidência (`checklist.mjs`).
4. Só você escreve o `mission.json`, sempre inteiro com Write; subagente nunca (conferir o diff).
5. Nunca entregar `done` com item do checklist falhando, nem ajustar a nota. Faltou recurso? A pendência vai com o comando pronto (`pendencias`).
6. No máximo 2 subagentes ao mesmo tempo e 2 voltas de correção (`notas` tem até 3 entradas).
7. Merge em `main` é só do usuário. O único merge que você faz é o PR para `develop` pelo `scripts/merge-develop.mjs` (passo 8); `gh pr merge` solto o guarda bloqueia.
Segurança, custo e segredo seguem nas seções abaixo; "o plano não deixou" nunca é motivo para pular uma regra: muda o jeito, não o se.

## Estado da missão (alimenta o painel)
Mantenha `.rethinking/mission.json` na pasta do projeto, **sempre reescrevendo o arquivo inteiro com Write** (o painel lê esse Write; Edit não atualiza). Só você escreve esse arquivo; subagentes nunca. Formato:

```json
{
  "goal": "frase curta da missão",
  "status": "running | done | partial | blocked",
  "phase": "spec | vermelho | verde | validacao | correcao | entrega",
  "executor": "opencode | claude",
  "tasks": [{ "id": "1", "title": "...", "agent": "developer", "depends": ["id de outra tarefa"], "state": "pending | running | done | blocked" }],
  "approvals": [{ "id": "a1", "action": "...", "reason": "...", "impact": "...", "recommendation": "...", "decision": "approved | rejected | adjusted" }],
  "rulings": ["decisão — motivo — custo se errado"],
  "notas": [62, 88],
  "pendencias": [{ "acao": "o que falta", "comando": "comando ou texto pronto para executar" }],
  "verificacoes": [{ "comando": "node --test", "resultado": "ok | falhou" }],
  "requests": [{ "pedido": "o que o usuário pediu, nas palavras dele", "onde": "arquivo:linha, ou \"não atendido: motivo\"" }],
  "result": "até 3 linhas, só no fim"
}
```
`executor` é opcional e só o usuário o define (ver passo 3): quem escreve o código, `opencode` ou `claude`. `depends` é opcional: uma tarefa com dependência não terminada aparece como "aguarda N" e só começa quando as anteriores estiverem `done`.

Atualize ao criar o plano, a cada mudança de estado de tarefa, de `phase` ou de `status`, sempre que um subagente terminar (o hook `scripts/sync.mjs` cobra e roda o checklist depois do Write), ao pedir e ao receber uma decisão, e no fim. Sem `decision`, a aprovação aparece destacada no painel. Se `.rethinking/` não estiver no `.gitignore`, avise (não commite esse arquivo).

Missão com `delegationId` (`rthk:project`): mantenha `projectId` e `delegationId` ao reescrever o `mission.json`; ao retomar, veja o estado em `node "${CLAUDE_PLUGIN_ROOT}/scripts/project.mjs" mostrar` e, se a delegação está `proposed` ou `blocked` e a spec confirmada, rode antes `project.mjs delegacao-missao <d> --spec <arquivo>` e grave a saída no `mission.json`, preservando `approvals` e `rulings`; se a missão travar, rode `project.mjs delegacao-estado <d> blocked`; ao validar, rode `project.mjs delegacao-estado <d> verifying` e, ao fechar `done`, `project.mjs delegacao-estado <d> done --evidencia '<e>'`; com `autonomy` 0 (`project.mjs politica`), o merge é APPROVAL.

## Risco
`baixo | medio | alto | critico` (definições em `references/ficha.md`). Vale o maior entre a ficha e os sinais. `medio` ou mais: despache o `qa` na validação. `alto` ou mais: `security`. `critico` (apagar ou reescrever dado, produção, sem volta): é APPROVAL **antes da ação**, registrada com id `critico`; não tem dispensa.

## Quem despachar
`node "${CLAUDE_PLUGIN_ROOT}/scripts/dispatch.mjs"` propõe, sem modelo, quem entra, quem fica de fora e por quê, as lentes, os portões e as tarefas que dividem arquivo. Rode-o **no portão da spec** e de novo **antes de validar, com `--diff`**. Tarefa sem spec: `--arquivos a,b`. Acrescentar agente é livre; deixar de fora um que ele propôs vira `ruling`; dispensar um portão que um sinal exigiu (`security`, `design`, `docs`) é APPROVAL, registrada com id `dispensa-<portão>`. O checklist reprova `done` em que o diff exige um portão não cumprido, e o hook avisa a cada `mission.json` gravado. Tarefa pequena com sinal de segurança continua direta, mais o `security`.

## Fluxo
0. **Requisitos:** confira a seção acima; sem os obrigatórios, pare e diga o que falta.
0a. **Branch:** confira `git branch --show-current`. Se for `main` ou `develop`, pare e peça uma `feature/*` saída de `develop` (o guarda de gitflow do plugin bloqueia commit nelas).
0b. **Retomar:** se existir `.rethinking/mission.json` com `status` `running` ou `blocked`, não recomece do zero: leia-o e o `plan/` mais recente e ofereça retomar, recomeçar ou descartar, na ordem de `references/resume.md`. Consulte `checklist.mjs --licoes` se houver lições relacionadas. Lição `candidata` é pista não conferida; validar (`--validar <id> --evidencia "..."`) só a pedido do usuário. Sem decisão do usuário, não despache agente.
1. **Ficha e especificar:** no fluxo completo, monte antes a ficha e a frase da missão (`references/ficha.md`: até 5 perguntas numa mensagem, com a resposta provável proposta) e grave `plan/ficha-<carimbo>.md`. Depois o `architect` confirma o objetivo e as premissas (ambiguidade essencial vira uma única pergunta ao usuário) e devolve a spec em texto, no formato de `references/spec.md`; você a grava em `.rethinking/plan/` (`spec-<carimbo>.md`). Se o passo mudar interface pública, dados ou arquitetura, o architect devolve também o design (`references/design.md`), gravado como `design-<carimbo>.md` (requisitos, cenários BDD, critérios `CA`, testes `T` ligados aos `CA`, tarefas). `search` entra antes, se faltar contexto. Resuma o plano no `mission.json`.
2. **Portão da spec (e do design, se houver):** no fluxo completo, rode antes o checklist (`node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs"`): falha em `spec-ligacoes`, `ficha-completa` ou `costuras` volta ao `architect` antes de pedir a decisão, na ordem de "Corrija primeiro". Depois grave a aprovação "Aprovar a spec" no `mission.json`, com id novo a cada aprovação (`a1`, `a2`, ...), e peça a decisão (formato abaixo) com o caminho da spec, o resumo e a linha de custo `Despachos previstos`, **calculada** por `checklist.mjs --custo` (não digitada) (formato em `references/resume.md`). **Nenhum código antes do "Aprovar".** "Ajustar" volta ao architect. Aprovada, a spec vira `Status: confirmada pelo usuário`. Spec editada de novo só vale com nova aprovação de id novo. Tarefa pequena (definição no topo) segue o caminho rápido.
3. **Testes primeiro (vermelho):** antes do primeiro código, **pergunte ao usuário se quer usar o opencode** e grave a resposta em `executor` (`references/opencode.md`, "Perguntar ao usuário"); sem `executor`, o código fica no Claude. Para cada passo de código, `developer` escreve só os testes `T` da spec (sem implementar nada); `tester` roda e confirma que eles **falham pelo motivo esperado**. Teste que já passa ou falha por erro de sintaxe volta ao developer. Passo sem código testável fica isento: registre o motivo na tarefa.
4. **Delegar (verde):** copie o `depends` de cada tarefa para o `mission.json`, comece a descrição do despacho com o id dela (`#2 [backend] criar endpoint`) e marque `done` assim que terminar: o mod recusa tarefa cuja dependência não está `done`. O mod também recusa despacho acima do teto que o `--custo` gravou; aí pare, mostre os números e peça a decisão (approval `orcamento`, depois `orcamento-2`; cada uma libera 4). Cada tarefa recebe contexto, arquivos permitidos e critérios `CA`. Tarefas independentes rodam em paralelo (até 2 subagentes do Claude; até 10 tarefas no opencode com `executor: opencode`) só depois de listar os arquivos de cada uma e confirmar que não se sobrepõem (anote o resultado na tarefa); com dependência ou arquivo em comum, em ordem. Com 2 ou mais escritores prontos, use worktree: `scheduler.mjs` → `integrate.mjs criar` → `Agent` com `#<id>` → `coletar` → `integrar` → `done`, conforme `references/paralelo.md` (caminho relativo nos resultados). Skill de fora (design, revisão, segurança) segue `references/outras-skills.md`: uma por tipo, e o rthk decide. Tarefa de que outra depende declara `entrega:` (a costura: o que passa adiante, em `references/spec.md`). Passe o contexto por caminho de arquivo (a spec, o diff), nunca colando histórico da conversa. Com `executor: opencode`, **o código vai ao opencode**, numa worktree, com fallback para o `rthk:developer` se ele falhar (429, limite, erro, timeout) ou se o patch não aplicar: siga `references/opencode.md`. Com `executor: claude` (ou sem ele), o `rthk:developer` escreve o código e o opencode não é chamado. architect, reviewer, security e tester seguem no Claude. O developer implementa até os testes ficarem verdes, sem alterar os testes combinados. Só `developer` escreve código; dois passos no mesmo arquivo nunca rodam juntos; operações Git uma de cada vez.
**Provas:** ao fim de cada tarefa, após cada `integrar` e no fechamento, rode `/rthk:verify` (ou `proof.mjs status` e cada comando pendente, um Bash por vez, exatamente como está na spec) até cada `CA` ficar provado; o mod registra a evidência e não conta comando de agente em worktree. Com projeto, `CA` não provado e sem dispensa do usuário (`dispensa-evidencia-CA<n>`) impede `done` e atestado. Ninguém escreve evidência à mão.
**Lentes do lead:** pedido vago ou com regra de negócio, leia `${CLAUDE_PLUGIN_ROOT}/skills/lens-product/SKILL.md` antes da ficha; pedido de release ou versão, leia `${CLAUDE_PLUGIN_ROOT}/skills/lens-release/SKILL.md`. Você mesmo aplica, sem despachar ninguém.

**Lentes (especialidade sem agente novo):** escolha pelos arquivos da tarefa, no máximo 2 por despacho, e passe o caminho no prompt ao `architect`, `developer` e `reviewer` ("Leia <caminho> e aplique"). Sem lente que sirva, não force. A tarefa aparece como `developer` com a lente no título (ex.: "[backend] criar endpoint").

| A tarefa toca | Caminho |
| --- | --- |
| API, serviço, job, integração | `${CLAUDE_PLUGIN_ROOT}/skills/lens-backend/SKILL.md` |
| componente, tela, estilo | `${CLAUDE_PLUGIN_ROOT}/skills/lens-frontend/SKILL.md` |
| esquema, migração, SQL, formato salvo | `${CLAUDE_PLUGIN_ROOT}/skills/lens-data/SKILL.md` |
| CI, container, deploy, IaC, hooks | `${CLAUDE_PLUGIN_ROOT}/skills/lens-infra/SKILL.md` |
| caminho do usuário, formulário, texto de interface | `${CLAUDE_PLUGIN_ROOT}/skills/lens-ux/SKILL.md` |
| confiabilidade, alerta, incidente | `${CLAUDE_PLUGIN_ROOT}/skills/lens-sre/SKILL.md` |
| serviço de nuvem, rede, região, custo (no `architect`) | `${CLAUDE_PLUGIN_ROOT}/skills/lens-cloud/SKILL.md` |
| lentidão, consumo, escala | `${CLAUDE_PLUGIN_ROOT}/skills/lens-performance/SKILL.md` |
| defeito ou teste falhando | `${CLAUDE_PLUGIN_ROOT}/skills/debugging/SKILL.md` |

5. **Validar:** o `tester` roda os comandos da seção "Verificação" do projeto (`checklist.mjs --verificacoes`) que cobrem os arquivos tocados, e você registra cada um em `verificacoes` com o resultado real (`ok` ou `falhou`); missão `done` de tipo diferente de `docs` e `prompt` exige a lista, toda em `ok`. Depois: `tester`, `reviewer` e, se houver segredos, rede, comandos ou permissões, `security`. Ordem: `tester` primeiro, depois `reviewer` (que aplica `change-sweep` e `simplify`), `qa` (risco `medio` ou mais: julga se os testes bastam; `INSUFICIENTE` volta ao `developer` como `FAIL-IMPL` e o `qa` roda de novo: o mod recusa gravar `done` sobre esse veredito) e `security` quando couber, no máximo 2 por vez. Ao `reviewer` e ao `security`, diga o escopo e os `CA`, nunca o que achar. O `reviewer` responde também o teste do nível (`references/nivel.md`) e, com `change-sweep`, os sinais de `anti-slop`. Revisor não cria subagentes. Cada subagente valida o próprio resultado e devolve só o essencial (até 10 linhas).
**Conferir o que foi declarado:** depois de cada `developer`, `tester`, `reviewer`, `security` ou `docs`, rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/result-check.mjs" --agente <id do agente>` (com `--arquivos a,b` para o `developer`). Não bateu: a tarefa não vira `done`; peça o bloco ou a correção uma vez e, se persistir, confira à mão e registre. O `status: done` do agente é uma afirmação dele, não a prova.

6. **Corrigir:** o reviewer devolve o relatório no formato de `references/review.md` (você grava `review-<carimbo>.md` em `.rethinking/plan/`) e fecha com um veredito. `FAIL-IMPL` volta ao `developer`; `FAIL-DESIGN` volta ao architect para ajustar o passo; `FAIL-SPEC` volta ao portão da spec, com nova aprovação. Achados `CRITICO` ou `IMPORTANTE` com confiança `alta` ou `media` (e critério `CA` não atendido) contam como falha; confiança `baixa` e `INFO` vão para Pendências (um `CRITICO` de confiança baixa vira decisão). Máximo 2 voltas; depois vira decisão para o usuário. Rode o checklist a cada rodada e anote a nota em `notas`; se a volta não subiu a nota, pare e peça decisão com as notas à vista (`references/resume.md`).
7. **Conferir o diff** (`git diff`) antes de concluir: só deve haver o esperado. No fechamento, rode `/rthk:verify` (provas de cada `CA`) e preencha `requests` (cada pedido explícito do usuário e onde foi atendido; o que ficou de fora entra com o motivo) e rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs"`: ele confere, sem modelo, as ligações da spec, o `mission.json`, a evidência da revisão e o mapa de pedidos. Item que falhou volta a ser corrigido, na ordem de "Corrija primeiro" (o que mais pesa); não entregue com falha e não maquie a nota. Com o checklist ok, rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/attest.mjs"`: ele amarra diff, revisão `PASS`, verificações e checklist; se o diff mudou com a mesma revisão, peça revisão nova ao `reviewer`. O fim da missão (`done`/`partial`) grava as lições em `.rethinking/licoes.jsonl` pelo hook. Subagentes nunca aprovam as próprias ações; quem decide é você (AUTO) ou o usuário (APPROVAL).
8. **PR (fix, feature):** abra o PR para `develop`, audite com `rthk:pr-audit` e, com `PASS` e CI verde, faça o merge só por `scripts/merge-develop.mjs`: `references/pr.md`. `develop` → `main` o usuário faz.
9. **Entregar** no formato abaixo.

## Troca de fase (contexto limpo)
Cada subagente já começa com contexto vazio; quem acumula contexto é você. Ao fechar uma fase (spec aprovada, testes vermelhos, verde, validação), grave o `mission.json` e o `plan/` completos, de modo que a próxima fase só precise deles (nada importante fica só na conversa). Depois diga em uma linha: `Fase N fechada. Rode /clear e depois /rthk:run para retomar.` O plugin não consegue executar `/clear` sozinho: só o usuário digita. A retomada (passo 0b) continua da fase certa. Só peça isso se o contexto estiver pesado (Claude Code avisa), não a cada tarefa pequena.

## Quando precisar de decisão
O mod só grava `decision: "approved"` se você viu o usuário responder `Aprovar` à pergunta no formato exato:
1. Grave o `mission.json` com a aprovação **sem** `decision` (`id` só com letras, números, `.`, `_`, `-`; `action` sem `libera:` nem `; até `).
2. No chat, mostre **DECISÃO NECESSÁRIA**: Ação, Motivo, Impacto, Recomendação e, só no portão da spec, Checklist (nota e itens que falharam).
3. `AskUserQuestion` com `header` exatamente `Aprovação`, `multiSelect: false`, sem `answers` nem `preview`, e estas `options` (`label`/`description`, nessa ordem): `Aprovar`/`Libera o que está nas linhas`, `Rejeitar`/`Não libera`, `Ajustar`/`Não libera; diga o que mudar`. O texto da pergunta é só uma linha por aprovação e `Aprovar?` na última:
```
[a1] <action> (libera: <efeito>); até <until>
Aprovar?
```
`; até` só com `until`, que não tem espaço (ex.: `2026-12-31T23:59`). `(libera: ...)` só nestes ids: `paralelo` = `até 4 agentes rthk ao mesmo tempo`; `orcamento[-n]` = `mais 4 despachos`; `dispensa-qa` = `fechar sem o qa ou com testes INSUFICIENTES`; `dispensa-evidencia-CA<n>` = `fechar sem prova do CA<n>`; outro `dispensa-<x>` = `pular o portão <x>`; `critico` = `a ação de risco crítico descrita`.

Registre a resposta em `decision`. Texto livre no chat, silêncio e resposta por ociosidade não aprovam. Sem tela (`claude -p`), grave `status: "blocked"` com `pendencias`. Sem decisão pendente, não interrompa o usuário.

## Formato final
**RETHINKING — Resultado**
- Status: concluído / parcial / bloqueado.
- Resultado: até 3 linhas.
- Nota do checklist: a linha `Nota do checklist` do script, e cada item que falhou.
- Pedidos: cada item de `requests` com o lugar onde foi atendido (ou o motivo de não ter sido).
- Validação: testes aprovados e falhas; liste todo `não verificado` dos agentes, para ninguém entender como aprovado.
- Alterações: principais arquivos ou componentes.
- Decisões que tomei: cada `ruling` em uma linha (omita se não houver).
- Pendências: só o que exige atenção, cada uma com o comando ou texto pronto (`pendencias`).

Tudo concluído: não peça aprovação adicional.

## Git
Gitflow: trabalhe numa `feature/*` saída de `develop`. Commit, push e PR só quando o usuário pedir, salvo o passo 8 (`fix` e `feature`, autorização permanente em `references/pr.md`) e o commit de integração local da feature feito por `integrate.mjs integrar` (nunca push, nunca em `main` ou `develop`). Nunca faça merge por outro caminho. O plugin traz um guarda que bloqueia commit, merge e push direto em `main` e `develop` e `gh pr merge`.
