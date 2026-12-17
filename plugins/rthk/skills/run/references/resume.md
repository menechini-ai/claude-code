# Retomar, registrar decisões e planejar custo

Três formatos que o orquestrador usa. Nada daqui muda o painel: ele lê só os campos conhecidos do `mission.json` e ignora o resto.

## Retomar uma missão

Quando: o passo 0 achou `.rethinking/mission.json` com `status` `running` ou `blocked` (por exemplo, o limite do plano parou o trabalho).

1. Leia `mission.json` e o `plan/` mais recente (spec, design e review com o carimbo mais novo). Não releia o código inteiro.
2. Confira o estado real: `git status --short --branch` e `git log --oneline -5`. Se a branch for outra, ou o diff não bate com as tarefas `done`, diga isso.
3. Mostre ao usuário, em até 6 linhas: objetivo, tarefas `done`, a próxima `pending`, decisão pendente (se houver) e o que mudou desde a última escrita.
4. Pergunte se retoma, recomeça ou descarta (AskUserQuestion, com recomendação). Silêncio não é resposta: sem decisão, não despache agente.
5. Retomando, não refaça tarefa `done`; ponha em `pending` só a que estava `running` (ela ficou incompleta). A spec aprovada continua valendo; mudar a spec exige nova aprovação.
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

No portão da spec, antes de pedir "Aprovar", inclua uma linha de custo calculada a partir das tarefas:

`Despachos previstos: <N> (<a> Sonnet, <b> Haiku); em paralelo: até 2; voltas de correção: até 2.`

Conte um despacho por chamada de subagente (architect, cada tarefa do developer, tester, reviewer, security, researcher). Se o total passar de uns 8 despachos, diga isso e recomende dividir a missão. Não é orçamento exato: serve para o usuário aprovar sabendo o tamanho.
