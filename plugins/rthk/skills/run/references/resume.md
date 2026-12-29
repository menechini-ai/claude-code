# Retomar, registrar decisões e planejar custo

Três formatos que o orquestrador usa. Nada daqui muda o painel: ele lê só os campos conhecidos do `mission.json` e ignora o resto.

## Retomar uma missão

Quando: o passo 0 achou `.rethinking/mission.json` com `status` `running` ou `blocked` (por exemplo, o limite do plano parou o trabalho).

1. Leia `mission.json` e o `plan/` mais recente (spec, design e review com o carimbo mais novo). Não releia o código inteiro.
2. Confira o estado real: `git status --short --branch` e `git log --oneline -5`. Se a branch for outra, ou o diff não bate com as tarefas `done`, diga isso.
3. Mostre ao usuário, em até 6 linhas: objetivo, tarefas `done`, a próxima `pending`, decisão pendente (se houver) e o que mudou desde a última escrita.
4. Pergunte se retoma, recomeça ou descarta (AskUserQuestion, com recomendação). Silêncio não é resposta: sem decisão, não despache agente.
5. Retomando, não refaça tarefa `done`; ponha em `pending` só a que estava `running` (ela ficou incompleta). A retomada preserva `done`: `project.mjs delegacao-missao` mantém `done` de mesmo id e título, `rulings` e, se nenhuma tarefa mudou, `approvals`; título diferente volta a `pending` com aviso no stderr. Tarefa `done` com registro de worktree pendente é recusada pelo mod: integre antes (`references/paralelo.md`). A spec aprovada continua valendo; mudar a spec exige nova aprovação, sempre com id novo (`a1`, `a2`, ...).
6. Se o limite do plano ainda estiver acima de 90%, siga as regras de custo do `SKILL.md` antes de despachar.

Missão `done` ou `partial` não se retoma: começa uma nova, citando a anterior em uma frase.

## Mapa de pedidos (`requests`)

Campo opcional do `mission.json`, preenchido antes de entregar: lista de `{ "pedido", "onde" }`, um item por pedido explícito do usuário. `onde` é `arquivo:linha` ou `não atendido: <motivo>`. O painel ignora o campo; o `checklist.mjs` exige a lista quando a missão está `done` ou `partial`.

## Notas por volta (`notas`) e pendências (`pendencias`)

`notas`: lista com a nota do checklist de cada rodada (a inicial e até 2 voltas, no máximo 3 entradas). Se uma volta não subiu a nota, não gaste a seguinte: vira decisão do usuário, com a nota de cada rodada à vista. Nunca ajuste a nota nem reescreva o histórico.

`pendencias`: obrigatório em `blocked` e `partial`. Lista de `{ "acao": "o que falta", "comando": "comando ou texto pronto para executar" }`. "Falta X" sem o comando pronto não vale: o usuário deve poder agir sem pedir mais nada.

## Registro de decisões (`rulings`)

Toda decisão AUTO que escolhe entre alternativas, corta escopo ou desempata vira uma entrada. Campo opcional no `mission.json`, lista de textos:

```json
"rulings": ["Usei o parser existente em vez de criar outro — evita dependência nova — custo se errado: reescrever 1 arquivo"]
```

Formato de cada texto: `<decisão> — <motivo> — custo se errado: <quanto>`. No fim, todas aparecem na linha "Decisões que tomei" do resultado, para nenhuma ficar enterrada. Decisão que muda arquitetura, apaga dado ou sai do escopo não é ruling: é APPROVAL.

## Plano de despachos (custo)

No portão da spec, antes de pedir "Aprovar", inclua a linha de custo que o script calcula (`node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs" --custo`), nunca uma linha digitada à mão:

`Despachos previstos: <N> (<a> Sonnet, <b> Haiku); em paralelo: até 2; voltas de correção: até 2.`

A conta do script: Sonnet = 1 `architect` + 2 `developer` por tarefa (testes vermelhos e código) + 1 `reviewer` (+ 1 `qa` com risco `medio` ou mais, + 1 `security` com `alto` ou mais); Haiku = 1 `tester` por tarefa (fase vermelha) + 1 `tester` de validação. Missão `docs` ou `prompt` não tem fase vermelha (1 `developer` por tarefa). `search` não entra (só se faltar contexto). Acima de 8 despachos (sem contar os testes vermelhos) o script já acrescenta "recomende dividir a missão". O `teto` soma aos previstos as duas voltas de correção, cada uma com `developer`, `tester`, `reviewer` e os portões do risco. O `--custo` grava `.rethinking/budget.json` e o mod recusa o despacho que passar do teto, até o usuário aprovar `orcamento` em `approvals`. Com `delegationId` no `mission.json` e `budget.dispatchesPerDelegation` declarado na política, o teto gravado é o menor entre o calculado e o declarado; sem a chave declarada ou sem `delegationId`, fica o calculado.

## Lições entre missões (`licoes.jsonl`)

Missão fechada (`done` ou `partial`) deixa lições em `.rethinking/licoes.jsonl`, gravadas pelo hook `sync.mjs`: decisões (`rulings`), pendências, achados `[GRAVIDADE|confiança]` da revisão mais nova e a nota final. O `SessionStart` mostra as três mais recentes. Antes de decidir algo parecido (ou no passo 0b), consulte o ledger:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/checklist.mjs" --licoes [termo...]
```

O ledger é local, sem rede e sem modelo, e deduplica por tipo e texto. Lição é histórico, não ordem: cite a que for útil no ruling ou na decisão, mas confira contra o código e a spec atuais.

## Verificações (`verificacoes`)

Campo opcional do `mission.json`: lista de `{ "comando", "resultado" }`, um item por comando da seção "Verificação" do projeto que cobre os arquivos tocados (`checklist.mjs --verificacoes` lista os comandos). `resultado` é `ok` ou `falhou`, com o que o comando de fato devolveu, nunca "deve passar". Missão `done` de tipo diferente de `docs` e `prompt` exige a lista, toda em `ok`. É o equivalente de medir no pior caso: o mesmo que o CI vai rodar, antes de entregar.

## Provas (`evidence.jsonl`)

Cada `CA` da spec tem uma linha em `## Provas` (`references/spec.md`). A evidência nasce do comando que o mod vê rodar ou da tabela do `reviewer` e fica amarrada ao snapshot do diff: mudar qualquer arquivo (ou a linha do `CA`) deixa a prova vencida. Ao retomar, veja o estado por critério e rode o que falta:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/proof.mjs"
```

Use `/rthk:verify` (ou rode cada comando pendente, um Bash por vez, exatamente como está na spec); `revisão` pendente pede despachar o `reviewer`. Ninguém escreve `evidence.jsonl` à mão nem roda `proof.mjs registrar` ou `proof.mjs conferir`. Com projeto, `CA` não provado e sem aprovação `dispensa-evidencia-CA<n>` válida impede `done` e atestado. Spec com o mesmo conteúdo já conferida por outra missão (linha `spec-fechada` no `evidence.jsonl`, gravada quando o `done` passa) não é cobrada de novo; editar a spec volta a cobrar. CA dispensado por aprovação passa no `conferir`, mas não grava `spec-fechada` nem fecha a spec.

## Atestado da entrega (`attest.jsonl`)

Com a missão `done`, a revisão `PASS` e o checklist sem falhas, rode antes de entregar:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/attest.mjs"
```

Ele grava em `.rethinking/attest.jsonl` um hash do snapshot do diff (sem `.rethinking/`), da revisão, das verificações e dos itens do checklist. O checklist passa a reprovar `missao-valida` se qualquer um mudar (diff editado, revisão mexida, verificação ou checklist alterado). Com o diff diferente e a mesma revisão, o `attest.mjs` recusa: peça revisão nova ao `reviewer` antes de atestar. Mudança do `docs` depois do atestado também muda o diff: revise e ateste de novo. Commit do mesmo conteúdo não muda o snapshot.
