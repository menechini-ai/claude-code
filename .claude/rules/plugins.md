---
paths:
  - "plugins/**"
  - ".claude-plugin/**"
---

# Plugins

- Criar ou renomear uma pasta em `plugins/` exige criar ou atualizar a entrada em `.claude-plugin/marketplace.json`. `claude plugin validate .` confere.
- Comandos, agentes e skills ganham o prefixo do plugin (`rthk:run`). Não repita o nome do plugin depois dos dois pontos mais que o necessário.
- Prefira skills a agentes para o que deve ser invocável direto. Agentes ficam para subtarefas que o orquestrador delega.
- O README de um plugin descreve o conteúdo (agentes, skills, comandos) e como rodar os testes. Detalhe de design e plano ficam na descrição do PR; `docs/` é só local e não vai para o Git.
- O corpo de uma skill é reinjetado inteiro a cada compactação: mantenha `SKILL.md` abaixo de uns 4 mil tokens e mova o detalhe para `references/`.
- Agente que só deve ler não recebe `Edit` nem `Write`. Dar `Bash` a um agente exige dizer no texto dele o que é permitido.
- Versão: o patch do `version` em `plugin.json` (rthk e ndbrain) sobe só no release `develop` → `main`, nunca em PR de `feature/*` para `develop`. No release, suba o patch num commit que entra na `develop` antes do PR para `main`.
