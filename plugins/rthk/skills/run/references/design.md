# Formato do design

Só entra quando um passo muda interface pública, dados (formato, esquema) ou a arquitetura. Passo que não toca nisso não leva design.

Arquivo: `.rethinking/plan/design-<AAAAMMDDHHmm>.md`, com o mesmo carimbo da spec. O `architect` devolve o texto; o orquestrador grava.

```
# Design: <título curto>

- Carimbo: <AAAAMMDDHHmm>
- Spec: spec-<AAAAMMDDHHmm>.md
- Status: rascunho | confirmado pelo usuário

## O que muda e por quê
Em 3 a 5 linhas: o problema que a spec não resolve sozinha e a escolha feita.

## Abordagem escolhida
Como fica (módulos, funções, formato dos dados). Diga o que cada parte recebe e devolve.

## Alternativas descartadas
- <alternativa>: <por que ficou de fora>, com número quando houver (despachos, arquivos tocados, linhas, minutos)

## Impacto
Quem usa isso hoje e o que quebra ou muda para essa pessoa. Migração, se houver.

## Riscos e decisões em aberto
- ...
```

Regras:
- Toda decisão tem porquê com número, não "ficou melhor": quantos arquivos a alternativa tocaria, quantos despachos custaria, o que quebraria.
- Todo ponto do design deve servir a um requisito `R` da spec. Ponto sem `R` é escopo extra: remova ou volte à spec.
- O design é aprovado junto com a spec, no mesmo portão. Mudança depois da aprovação exige nova aprovação.
- Se o reviewer devolver `FAIL-DESIGN`, o architect revisa este arquivo, não a spec.
