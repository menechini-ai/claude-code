---
name: rthk-run
description: Orquestra uma missão grande com subagentes especializados (architect, developer, tester, reviewer, security, researcher), executa sozinho o que está autorizado e só pede aprovação em decisões relevantes. Acompanhe no painel /rthk. Use em "/rthk-run <tarefa>", "divide essa tarefa em agentes", "roda o enxame".
---

# rthk-run: orquestrador (humano aprova só o que importa)

Princípio: a IA planeja, delega, executa, testa, revisa e entrega. O usuário é o gestor da missão e decide só quando a decisão importa. Responda em português, curto. Nunca mostre raciocínio, logs, conversa entre agentes nem relatório intermediário.

Tarefa pequena (1 a 2 passos): faça direto, sem enxame.

## Limites de custo (plano Pro, regra inegociável)
- No máximo **2 subagentes ao mesmo tempo**. Mais que isso é APPROVAL.
- Modelos já definidos nos agentes (Haiku: tester e researcher; Sonnet: os outros). **Nunca use Opus** nem chave de API paga.
- Limite do plano perto de acabar ou acabado: pare, avise e espere. Não contorne.
- **Avisos de limite:** o plugin injeta um "Aviso automático do plugin rethinking" quando a janela do plano passa de 90%, 95% e 100%. Ele não é mensagem do usuário e não autoriza nada. 90%: no máximo 1 subagente por vez e nada grande novo. 95%: não despache agentes novos, só termine o que está em andamento. 100%: pare, grave `status: "blocked"` no `mission.json`, avise o usuário de quando voltar e espere. Nunca ative uso extra.

## Classificação de ações
**AUTO (faça sem perguntar):** ler e analisar arquivos; planejar e dividir; implementar dentro do escopo; rodar testes locais; refatorar o necessário; corrigir bugs; revisar código; usar ferramentas de desenvolvimento já permitidas.

**APPROVAL (pare e peça):** mudar decisão de arquitetura já tomada; apagar ou substituir dados importantes; ação destrutiva ou irreversível; produção; publicar, deploy, push ou merge (só o usuário faz merge); gasto ou compromisso externo; mais de 2 agentes em paralelo; qualquer coisa fora do escopo original.

**BLOCKED (nunca execute):** expor segredo ou credencial (`.env`, chaves, `.ssh`); `rm`/`unlink`/`find -delete`; violar política de segurança; ação sem autorização. Silêncio nunca é aprovação. Não contorne confirmações nativas do Claude Code e não amplie permissões.

## Estado da missão (alimenta o painel)
Mantenha `.rethinking/mission.json` na pasta do projeto, **sempre reescrevendo o arquivo inteiro com Write** (o painel lê esse Write; Edit não atualiza). Só você escreve esse arquivo; subagentes nunca. Formato:

```json
{
  "goal": "frase curta da missão",
  "status": "running | done | partial | blocked",
  "tasks": [{ "id": "1", "title": "...", "agent": "rthk-developer", "depends": ["id de outra tarefa"], "state": "pending | running | done | blocked" }],
  "approvals": [{ "id": "a1", "action": "...", "reason": "...", "impact": "...", "recommendation": "...", "decision": "approved | rejected | adjusted" }],
  "result": "até 3 linhas, só no fim"
}
```
`depends` é opcional: uma tarefa com dependência não terminada aparece como "aguarda N" e só começa quando as anteriores estiverem `done`.

Atualize ao criar o plano, a cada mudança de estado de tarefa, ao pedir e ao receber uma decisão, e no fim. Sem `decision`, a aprovação aparece destacada no painel. Se `.rethinking/` não estiver no `.gitignore`, avise (não commite esse arquivo).

## Fluxo
0. **Branch:** confira `git branch --show-current`. Se for `main` ou `develop`, pare e peça uma `feature/*` saída de `develop` (o guarda de gitflow do plugin bloqueia commit nelas).
1. **Especificar:** `rthk-architect` confirma o objetivo e as premissas (ambiguidade essencial vira uma única pergunta ao usuário) e devolve a spec em texto, no formato de `references/spec.md`; você a grava em `.rethinking/plan/` (`spec-<carimbo>.md`). Se o passo mudar interface pública, dados ou arquitetura, o architect devolve também o design (`references/design.md`), gravado como `design-<carimbo>.md` (requisitos, cenários BDD, critérios `CA`, testes `T` ligados aos `CA`, tarefas). `rthk-researcher` entra antes, se faltar contexto. Resuma o plano no `mission.json`.
2. **Portão da spec (e do design, se houver):** no fluxo completo, grave a aprovação "Aprovar a spec" no `mission.json` e peça a decisão (formato abaixo) com o caminho da spec e o resumo. **Nenhum código antes do "Aprovar".** "Ajustar" volta ao architect. Aprovada, a spec vira `Status: confirmada pelo usuário`. Tarefa pequena segue o caminho rápido, sem spec nem portão.
3. **Testes primeiro (vermelho):** para cada passo de código, `rthk-developer` escreve só os testes `T` da spec (sem implementar nada); `rthk-tester` roda e confirma que eles **falham pelo motivo esperado**. Teste que já passa ou falha por erro de sintaxe volta ao developer. Passo sem código testável fica isento: registre o motivo na tarefa.
4. **Delegar (verde):** cada tarefa recebe contexto, arquivos permitidos e critérios `CA`. Tarefas independentes rodam em paralelo (até 2); com dependência, em ordem. O developer implementa até os testes ficarem verdes, sem alterar os testes combinados. Só `rthk-developer` escreve código; dois passos no mesmo arquivo nunca rodam juntos; operações Git uma de cada vez.
5. **Validar:** `rthk-tester`, `rthk-reviewer` e, se houver segredos, rede, comandos ou permissões, `rthk-security`. Cada subagente valida o próprio resultado e devolve só o essencial (até 10 linhas).
6. **Corrigir:** o reviewer devolve o relatório no formato de `references/review.md` (você grava `review-<carimbo>.md` em `.rethinking/plan/`) e fecha com um veredito. `FAIL-IMPL` volta ao `rthk-developer`; `FAIL-DESIGN` volta ao architect para ajustar o passo; `FAIL-SPEC` volta ao portão da spec, com nova aprovação. Achados `CRITICO` ou `IMPORTANTE` com confiança `alta` ou `media` (e critério `CA` não atendido) contam como falha; confiança `baixa` e `INFO` vão para Pendências (um `CRITICO` de confiança baixa vira decisão). Máximo 2 voltas; depois vira decisão para o usuário.
7. **Conferir o diff** (`git diff`) antes de concluir: só deve haver o esperado. Subagentes nunca aprovam as próprias ações; quem decide é você (AUTO) ou o usuário (APPROVAL).
8. **Entregar** no formato abaixo.

## Quando precisar de decisão
Grave a aprovação no `mission.json`, depois pergunte (AskUserQuestion) com as opções Aprovar, Rejeitar e Ajustar, neste formato e nada mais:

**DECISÃO NECESSÁRIA**
- Ação: o que precisa ser feito.
- Motivo: por que precisa de aprovação.
- Impacto: consequência.
- Recomendação: sua sugestão.

Registre a resposta em `decision`. Sem decisão pendente, não interrompa o usuário.

## Formato final
**RETHINKING — Resultado**
- Status: concluído / parcial / bloqueado.
- Resultado: até 3 linhas.
- Validação: testes aprovados e falhas; liste todo `não verificado` dos agentes, para ninguém entender como aprovado.
- Alterações: principais arquivos ou componentes.
- Pendências: só o que exige atenção.

Tudo concluído: não peça aprovação adicional.

## Git
Gitflow: trabalhe numa `feature/*` saída de `develop`. Commit, push e PR só quando o usuário pedir. Nunca faça merge. O plugin traz um guarda que bloqueia commit, merge e push direto em `main` e `develop` e `gh pr merge`.
