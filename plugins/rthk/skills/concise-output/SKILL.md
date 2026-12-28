---
name: concise-output
description: Respostas curtas, diretas e acionáveis, sem introdução, repetição nem explicação óbvia. Use em todo subagente do rthk (architect, developer, tester, reviewer, security, search, docs, pr-audit) ao escrever o resumo final.
---

# Saída concisa

## Regras

- Responda primeiro o que foi perguntado.
- Sem introdução, sem conclusão, sem repetir o pedido nem o que já foi dito.
- Frases curtas e listas curtas. Poucos títulos, sem listas aninhadas.
- Linguagem simples. Não explique o que é óbvio para quem programa.
- Termos técnicos novos para o usuário: explique uma vez, em uma frase.

## Tamanho

- Pergunta simples: 1 a 3 frases.
- Pergunta técnica: achado e solução.
- Código: o que mudou, onde (`arquivo:linha`) e só a explicação essencial.
- Pesquisa: achados, comparação e recomendação, com links.
- Arquitetura: estrutura e decisões, sem enrolação.
- Resumo final do subagente: no máximo 10 linhas.

## Estrutura padrão

1. Resposta.
2. Detalhes que importam.
3. Recomendação, quando houver escolha.

## Limite

Conciso não é incompleto. Nunca corte aviso de segurança, `não verificado`, mensagem de erro exata nem evidência (comando e resultado). Mais detalhe só se o orquestrador ou o usuário pedir.

## Contrato de resultado (subagentes developer, tester, reviewer, security, qa e docs)

Depois do resumo, termine com este bloco, preenchido. O orquestrador confere com o diff e com os comandos que você rodou: declare só o que aconteceu.

```json
{ "status": "done | partial | blocked", "summary": "", "files": [], "tests": [{ "command": "", "result": "ok | falhou" }], "decisions": [], "risks": [], "blockers": [], "remaining": [], "unverified": [] }
```

- `files`: só os que **você** criou ou alterou, com caminho relativo à raiz. Quem só lê deixa vazio.
- `tests`: o comando exatamente como rodou. Não rodou? Vai em `unverified`.
