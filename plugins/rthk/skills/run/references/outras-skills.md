# Combinando com outras skills

O rthk decide o **quê** e o **porquê** (ficha, spec, portão, checklist). Outra skill traz técnica para executar uma parte melhor. Ela nunca derruba uma regra do rthk: se mandar algo que reprova no checklist ou nas regras sem exceção, vale o rthk.

## Como combinar

1. A pessoa cita a skill, ou você vê uma instalada que resolve uma parte.
2. Termine antes a ficha e a spec. A outra skill entra na execução (passo 4) ou na validação (passo 5), nunca no lugar do portão.
3. Passe a ela o contexto por caminho de arquivo (a ficha e a spec), não colando histórico.
4. O resultado dela passa pelo checklist como qualquer outro.

## Encaixes

| Precisa de | Tipo de skill | Entra em |
| --- | --- | --- |
| Direção de arte, interface, tipografia | design (por exemplo `frontend-design`) | passo 4, no `developer` |
| Revisão de código por bugs | revisão (por exemplo `code-review`) | passo 5, junto com o `reviewer` |
| Varredura de segurança mais funda | segurança (por exemplo `claude-security`) | passo 5, junto com o `security` |
| Limpar o diff | `simplify` | já está no `developer` e no `reviewer`: não chame outra igual |
| Pesquisa no código ou em fonte oficial | pesquisa | antes da spec, no `search` |

## O que não fazer

- Duas skills do mesmo tipo na mesma missão (duas de revisão, duas de design): elas brigam e o resultado vira uma média sem dono. Uma por tipo.
- Deixar a outra skill reescrever o objetivo ou a spec sem passar de novo pelo portão.
- Aceitar dela um número abaixo do que o projeto exige (cobertura, lint, limite de custo).
- Rodar skill de fora que use chave de API paga ou uso extra: a regra do plano vale para todas.
