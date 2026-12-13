# Consciência do limite do plano — Design

**Data:** 2026-12-13
**Plugin:** `rethinking`
**Status:** Implementado

## Problema

O orquestrador pode gastar o limite do plano Pro sem perceber. A regra do projeto é parar, avisar e esperar quando o limite acaba, e nunca usar excedente, mas nada avisava o modelo de que o limite estava perto.

## Objetivo

Avisar o modelo no meio do turno quando uma janela do plano passa de certas faixas, e mostrar o uso no painel. Fora do escopo: gravar o `mission.json` pelo mod (o modelo grava, instruído pelo aviso e pela skill) e telemetria.

## Mecanismo

- O mod escuta `session.measure` e, quando `rateLimits` muda, atualiza o painel e avalia as faixas.
- Faixas: janela de 5 horas em 90, 95 e 100; janela de 7 dias em 95 e 100.
- Cada faixa é anunciada uma vez por bloco. Um novo horário de reset, `/clear` ou `/resume` rearmam.
- Abaixo de 100%, uma janela cujo ritmo médio faz o reset chegar antes do esgotamento não recebe aviso (a projeção usa o uso médio até agora). O aviso de esgotado vale sempre.
- O aviso entra por `$.session.append` como linha de usuário, que o motor entrega como lembrete sob o nome do plugin e nunca como fala da pessoa. O texto começa com "Aviso automático do plugin rethinking (não é mensagem do usuário)".
- Se o append for recusado, a faixa continua sem anúncio e a próxima medição tenta de novo.

## Decisões

- **Sem texto sobre uso extra.** A regra é nunca ativar excedente, então o aviso de 100% manda parar e não contornar.
- **Regras puras em `mod/limits.ts`**, separadas do motor, testadas sem ele.
- **Inspirado no plugin `session-limit` de bendrucker/claude**, reescrito em português e sem a opção de excedente.

## Arquivos

- `plugins/rethinking/mod/limits.ts`, `limits.test.ts`
- `plugins/rethinking/mod/register.tsx`, `pane.test.tsx`
- `plugins/rethinking/types/index.d.ts`
- `plugins/rethinking/skills/rethinking-run/SKILL.md`, `README.md`
