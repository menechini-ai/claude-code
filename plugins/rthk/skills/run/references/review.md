# Formato da revisão

O `reviewer` devolve o relatório como texto, só leitura. O orquestrador grava em `.rethinking/plan/review-<AAAAMMDDHHmm>.md`, com o mesmo carimbo da spec. Rodadas de correção reaproveitam o arquivo e acrescentam uma seção "Rodada N".

```
# Revisão: <título curto>

- Carimbo: <AAAAMMDDHHmm>
- Spec: spec-<AAAAMMDDHHmm>.md
- Veredito: PASS | FAIL-IMPL | FAIL-DESIGN | FAIL-SPEC

## Critérios de aceitação
| CA | Atendido | Evidência |
| --- | --- | --- |
| CA1 | sim / não / não verificado | arquivo:linha, teste ou comando |

## Nível
- N1: sim | não — evidência (perguntas em `references/nivel.md`)
- N2 a N5: idem

## Achados
[GRAVIDADE|confiança] arquivo:linha — problema. Correção: ...

## Não verificado
- <o que o revisor não conseguiu checar e por quê>
```

Regras:
- Veredito `PASS` só se a spec estiver `confirmada pelo usuário`, as 5 perguntas do nível (`references/nivel.md`) forem `sim` com evidência, todo `CA` estiver `sim` e não houver `CRITICO` nem `IMPORTANTE` com confiança `alta` ou `media`.
- `FAIL-IMPL`: o código não cumpre a spec. `FAIL-DESIGN`: a abordagem do passo está errada. `FAIL-SPEC`: a própria spec tem furo ou contradição.
- `CA` marcado `sim` precisa de evidência concreta: `arquivo:linha`, comando entre crases, id de teste (`T1`) ou nome de arquivo. "ok" e "verificado" não são evidência. Sem evidência, é `não verificado`. Todo `CA` da spec aparece na tabela; o `checklist.mjs` reprova `sim` sem evidência, `CA` ausente e `PASS` com `CA` que não está `sim`.
- Achados repetidos viram um só, com a lista de locais. Escala de gravidade e confiança: a mesma do `reviewer.md`.
