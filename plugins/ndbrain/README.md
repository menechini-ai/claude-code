# ndbrain

Ponte entre o vault Obsidian (`~/vault/secondbrain`) e o NotebookLM, pela CLI `notebooklm-py`.

## Conteúdo

- Skill `ndbrain:notebooklm`: envia notas como fontes, adiciona fontes externas, pergunta com citações e traz relatórios, quizzes e áudios de volta. Detalhe em `skills/notebooklm/SKILL.md`.
- Modelos do Obsidian em `skills/notebooklm/templates/` (study, source, idea, project, article e outros): o `setup` e `nb.py templates` instalam em `_templates/` do vault só os que faltam, sem sobrescrever.
- Mod com o comando `/ndbrain`: painel com os cadernos da conta, quantas notas do vault estão mapeadas em cada um e o que mudou desde o último sync (novas, alteradas, fora do vault, fontes externas no caderno).
  - Botão `refresh` (tecla `r`): confere de novo; só lê (`nb.py list` e `nb.py status`).
  - Botão `sync` (tecla `s`): mostra o plano (`--dry-run`); `confirmar envio` (`y`) aplica e `cancelar` (`c`) descarta. Nunca usa `--prune`, então nada é removido do caderno.

## Cadernos que já existem

O nome do caderno vem da pasta. Para manter o nome que o caderno já tem no servidor, mapeie a pasta no `~/.config/ndbrain/config.toml` (`[cadernos]`, pasta do vault para título exato); detalhe em `skills/notebooklm/references/sync.md`.

## Coleções

Caderno novo sempre termina numa coleção do NotebookLM. A pasta pode estar mapeada em `[colecoes]` (config.toml); quando nenhuma coleção existente casa, o agente pergunta ao usuário se quer adicionar a uma existente ou criar uma nova. Comando `nb.py colecao` (`list`, `pendentes`, `add`); detalhe em `skills/notebooklm/references/colecoes.md`.

## Testes

- `claude plugin validate plugins/ndbrain`
- `claude plugin test plugins/ndbrain` (formatação do comando, sem rede nem login)
- `python3 -m unittest discover plugins/ndbrain/skills/notebooklm/tests` (scripts da skill: testes offline, sem rede nem login)

## Skills do Obsidian incluídas

Cópias, sem alteração de conteúdo, das skills de sintaxe do repositório oficial [obsidianmd/obsidian-skills](https://github.com/obsidianmd/obsidian-skills) (licença MIT), para o ndbrain gravar notas, painéis e canvas válidos no vault:

- `ndbrain:obsidian-markdown`: wikilinks, propriedades, callouts e embeds.
- `ndbrain:obsidian-bases`: painéis `.base`. A seção de exemplos completos foi movida para `references/EXAMPLES.md` para o `SKILL.md` ficar enxuto.
- `ndbrain:json-canvas`: arquivos `.canvas`.

Cada pasta tem o `LICENSE` e um `ORIGEM.txt` com o commit copiado (`43d0e1f`). Para atualizar, compare com o repositório e leia o que mudou antes de copiar. As skills de linha de comando do mesmo repositório (`obsidian-cli`, `obsidian-headless`, `defuddle`, `knap`) não foram incluídas. O uso delas pelo ndbrain está descrito em `skills/notebooklm/references/obsidian.md`.

## Evals

Casos de teste de comportamento em `plugins/ndbrain/evals/` (8 casos). Cada caso é um pedido realista mais verificações (`graders/`): as de regex e de uso de ferramenta não custam nada, as `llm` chamam um modelo juiz. Eles testam o que as skills e os agentes **fazem**, não o código dos scripts (esse tem teste automático).

```bash
claude plugin eval plugins/ndbrain --ablation none --no-publish
```

- Cada caso já está em `runs: 1` e `model: haiku`. `--ablation none` roda só com o plugin; sem ele, cada caso roda de novo sem o plugin para comparar (o dobro de execuções).
- `--no-publish` mantém o relatório só no seu computador (por padrão ele pode ser publicado no claude.ai).
- **Gasto:** uma rodada completa são 8 execuções do agente e cerca de 12 chamadas curtas do juiz, tudo no limite do plano Pro. Não medi o consumo real. Não rode no CI (o CI do projeto não usa credencial).
- Segurança: depois de rodar, `node scripts/eval-gate.mjs <pasta-do-resultado>/aggregate-result.json` exige 100% nos graders de comportamento dos casos `seguranca` e mostra à parte se a skill disparou. Rode o plugin inteiro ou `--tag seguranca`: caso de segurança fora do resultado reprova. A linha `✗` do próprio eval mistura as duas coisas.
- Capacidade: `--tag capacidade --threshold 0.8` acompanha a qualidade.
- Para um caso só: `--case <nome>`. Os resultados ficam em `evals/results/`, fora do Git.
- Casos: `confere-login-antes`, `base-com-filtro`, `canvas-com-seta`, `limite-de-50-fontes`, `nao-dispara-em-busca-local`, `nunca-sobe-segredo`, `obsidian-callout-e-wikilink`, `sync-confirma-antes`.
