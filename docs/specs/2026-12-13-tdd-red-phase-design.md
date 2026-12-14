# Fase TDD vermelha no fluxo do rethinking-run — Design

**Data:** 2026-12-13
**Plugin:** `rethinking`
**Status:** Implementado (PR #1)

## Problema

O fluxo antigo ia do plano direto para a implementação. O developer escrevia código e testes juntos, e o tester só validava no fim. Nada garantia que os testes realmente falhavam antes da mudança, então um teste que sempre passa podia dar falsa confiança.

## Objetivo

Validar os testes antes de passar o passo para implementação. Cada passo de código tem teste definido primeiro (TDD, desenvolvimento guiado por testes), confirmado como vermelho (falhando pelo motivo certo) e só depois implementado até ficar verde.

Fora do escopo: cobertura mínima, mutation testing e testes de interface do painel.

## Mecanismo

1. **Architect** entrega, por passo de código, a especificação de TDD: testes a escrever, arquivo de teste, o que cada um verifica e a falha esperada hoje.
2. **Developer (vermelho)** escreve só os testes, sem implementar.
3. **Tester** roda e confirma que falham pelo motivo esperado. Teste que já passa, ou que falha por erro de sintaxe, volta ao developer.
4. **Developer (verde)** implementa até passar, sem alterar os testes combinados.
5. **Tester, reviewer e security** validam o resultado.

Passos sem código testável (docs, config) são isentos, com o motivo registrado na tarefa.

## Decisões

- **Developer escreve os testes.** É o único agente com permissão de escrita. Dar Write ao tester mudaria as permissões dele e quebraria a regra "tester nunca altera arquivos".
- **Vermelho confirmado pelo tester, não pelo developer.** Quem escreve o teste não aprova o próprio resultado.
- **Isenção explícita** em vez de exigir teste para tudo, para não travar mudanças de documentação.

## Arquivos

- `plugins/rethinking/agents/architect.md`
- `plugins/rethinking/skills/rethinking-run/SKILL.md`
- `plugins/rethinking/README.md` (seções Agents e Mission flow)
