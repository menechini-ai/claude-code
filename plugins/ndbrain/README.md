# ndbrain

Ponte entre o vault Obsidian (`~/vault/secondbrain`) e o NotebookLM, pela CLI `notebooklm-py`.

## Conteúdo

- Skill `ndbrain:notebooklm`: envia notas como fontes, adiciona fontes externas, pergunta com citações e traz relatórios, quizzes e áudios de volta. Detalhe em `skills/notebooklm/SKILL.md`.
- Mod com o comando `/ndbrain`: painel com os cadernos da conta, quantas notas do vault estão mapeadas em cada um e o que mudou desde o último sync (novas, alteradas, fora do vault, fontes externas no caderno).
  - Botão `refresh` (tecla `r`): confere de novo; só lê (`nb.py list` e `nb.py status`).
  - Botão `sync` (tecla `s`): mostra o plano (`--dry-run`); `confirmar envio` (`y`) aplica e `cancelar` (`c`) descarta. Nunca usa `--prune`, então nada é removido do caderno.

## Testes

- `claude plugin validate plugins/ndbrain`
- `claude plugin test plugins/ndbrain` (formatação do comando, sem rede nem login)
- `python3 -m unittest discover plugins/ndbrain/skills/notebooklm/tests` (script da skill)
