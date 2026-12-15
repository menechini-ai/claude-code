# ndbrain

Ponte entre o vault Obsidian (`~/vault/secondbrain`) e o NotebookLM, pela CLI `notebooklm-py`.

## Conteúdo

- Skill `ndbrain:notebooklm`: envia notas como fontes, adiciona fontes externas, pergunta com citações e traz relatórios, quizzes e áudios de volta. Detalhe em `skills/notebooklm/SKILL.md`.
- Mod com o comando `/ndbrain`: lista os cadernos da conta e quantas notas do vault estão mapeadas em cada um. Só lê; roda `skills/notebooklm/scripts/nb.py list`.

## Testes

- `claude plugin validate plugins/ndbrain`
- `claude plugin test plugins/ndbrain` (formatação do comando, sem rede nem login)
- `python3 -m unittest discover plugins/ndbrain/skills/notebooklm/tests` (script da skill)
