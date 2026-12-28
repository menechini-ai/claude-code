---
paths:
  - "plugins/*/mod/**"
  - "plugins/*/hooks/hooks.json"
---

# Mods

Um mod é o módulo de hooks de um plugin: TypeScript que o Claude Code carrega pela lista `modules` de `hooks/hooks.json`.

- O código e os testes ficam em `plugins/<nome>/mod/`. O `hooks.json` aponta para o ponto de entrada com caminho relativo à própria pasta: `{ "modules": ["../mod/register.tsx"] }`.
- Todo hook de bloqueio (`agent.spawn`, `tool.call`, `session.send`, `session.receive` e os outros que `claude plugin validate` lista) precisa de `.catch`. Um hook que falha é ignorado; o `.catch` decide se a ação passa ou é recusada. Um observador repassa com `.catch(($, e, next) => next(e))`; um guarda recusa. `node scripts/check-gating-catch.mjs plugins/<nome>` falha no CI se faltar.
- Os tipos de `claude-code` ficam em `plugins/<nome>/.claude-plugin/types/`. O Claude Code os gera ao carregar o plugin de uma pasta (`--plugin-dir`); não são versionados.
- Um mod importa só arquivos do próprio plugin e `claude-code`.
- Depois de mudar um mod, rode `claude plugin validate plugins/<nome>` e `claude plugin test plugins/<nome>`.
- Todo estado que o painel lê do disco é filtrado pela missão atual e tem teste com sobra de missão anterior.
