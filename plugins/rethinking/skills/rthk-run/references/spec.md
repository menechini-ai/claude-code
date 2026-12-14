# Formato da spec

Arquivo: `.rethinking/plan/spec-<AAAAMMDDHHmm>.md`. A pasta é local e fica fora do Git. Use o mesmo carimbo de data e hora em todos os arquivos da mesma missão (`spec-`, `design-` e `review-` em `.rethinking/plan/`).

```
# Spec: <título curto>

- Carimbo: <AAAAMMDDHHmm>
- Branch: <feature/...>
- Status: rascunho | confirmada pelo usuário

## Objetivo e premissas
Uma frase de objetivo. Premissas em lista. Dúvida em aberto vira pergunta, não chute.

## Requisitos
- R1: <o que o sistema deve fazer>
- R2: ...

## Cenários (BDD)
BDD é descrever o comportamento em frases antes de testar.
- C1 (R1): Dado <situação>, quando <ação>, então <resultado observável>.

## Critérios de aceitação
- CA1 (C1): <frase que dá para conferir como verdadeira ou falsa>

## Testes planejados (fase vermelha)
- T1 (CA1): <arquivo de teste>, <o que verifica>, <falha esperada hoje>

## Tarefas
- [ ] 1. <passo pequeno e verificável> — arquivos: ... — depende de: ...

## Fora de escopo, casos de borda e riscos
- ...
```

Regras:
- Todo `CA` nasce de um cenário e todo teste aponta para um `CA`. Teste sem `CA`, ou `CA` sem teste, é buraco na spec.
- Passo sem código testável (docs, config) não leva `T`, mas leva `CA` conferível por comando.
- Spec nova só no fluxo completo. Tarefa pequena (até 2 arquivos, sem mudar interface, dados nem CI) segue o caminho rápido, sem spec e sem portão.
- Depois da aprovação, mudar a spec exige nova aprovação.
