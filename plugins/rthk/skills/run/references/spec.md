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

## Provas
- CA1 [unidade]: `node --test x.test.mjs`
- CA2 [revisao]: revisão
- CA3 [navegador]: não verificado: sem navegador

## Testes planejados (fase vermelha)
- T1 (CA1): <arquivo de teste>, <o que verifica>, <falha esperada hoje>

## Tarefas
- [ ] 1. <passo pequeno e verificável> — arquivos: ... — depende de: ... — entrega: <o que passa para o passo seguinte>

## Fora de escopo, casos de borda e riscos
- ...
```

Regras:
- Critério não é adjetivo: "fica melhor", "código limpo" e "experiência boa" não valem. Escreva o número, o comando entre crases ou o texto exato entre aspas, em no máximo 30 palavras (o `checklist.mjs` reprova o vago e o longo). Exemplo: "o `oxlint` termina com 0 erros", não "o código fica limpo".
- Todo `CA` nasce de um cenário e todo teste aponta para um `CA`. Teste sem `CA`, ou `CA` sem teste, é buraco na spec.
- Passo sem código testável (docs, config) não leva `T`, mas leva `CA` conferível por comando, escrito entre crases na própria linha do `CA` (o `checklist.mjs` aceita `CA` sem `T` só assim).
- Todo `CA` tem linha em `## Provas`: comandos entre crases (o tipo entre colchetes é `unidade`, `integracao`, `e2e`, `estatica`, `seguranca`, `navegador`, `desempenho` ou `revisao`), `revisão`, ou `não verificado: <motivo>`. Com vários comandos, todos precisam passar. Com projeto, `CA` sem linha em `## Provas` reprova `spec-ligacoes`. A evidência nasce do comando que o mod vê rodar ou da tabela do `reviewer`; ninguém escreve evidência à mão, e mudar arquivo ou a linha do `CA` vence a prova.
- Tarefa de que outra depende diz `entrega:` (o arquivo, a função ou a interface que o passo seguinte vai usar). É a costura entre passos: sem ela, o `developer` seguinte adivinha.
- Spec nova só no fluxo completo. Tarefa pequena (até 2 arquivos, sem mudar interface, dados nem CI) segue o caminho rápido, sem spec e sem portão.
- Depois da aprovação, mudar a spec exige nova aprovação.
- Em `arquivos:` vão só caminhos, separados por vírgula (sem anotação como `(novo)`).
