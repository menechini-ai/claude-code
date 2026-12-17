# Nota completa — trazer o NotebookLM para o Obsidian como estudo, artigo ou projeto (básico ao avançado)

> Rode os comandos dentro da pasta da skill (`cd` para a pasta do `SKILL.md`); os caminhos `scripts/nb.py` são relativos a ela.

Use sempre que o usuário pedir para trazer, sincronizar ou salvar no Obsidian o que está no NotebookLM ("traz o caderno para o vault", "vira nota", "faz o estudo do caderno"). Um `pull report` solto ou um `ask` sem preparo gera texto curto e raso. O alvo aqui é uma **nota completa**, que ensina do zero até o nível avançado.

## Escolha o tipo (pergunte se o pedido não disser)

| Pedido | Modelo (leia em `_templates/`) | Onde grava |
|---|---|---|
| estudo de um conceito ("estuda", "vira estudo") | `study.md` | `study/<coleção>/<caderno>/<conceito>.md` (ex.: `study/ai/graphrag/graphrag.md`; pasta vem de `[cadernos]` no config) |
| artigo técnico reproduzível ("vira artigo") | `article.md` | `study/articles/<tema>.md` |
| projeto ("documenta o projeto") | `project.md` (visão geral) + `project-topic.md` (arquitetura, operação etc.), `decision.md` e `procedure.md` quando couber | `projects/<slug>/`, um arquivo por assunto |

`projects/` só a pedido do usuário (pode ter conteúdo sensível). Se o assunto já tem estudo, o artigo e o projeto apontam para ele por `[[link]]` em vez de repetir.

## Fluxo

1. **Mapear o assunto.** `nb.py list` e `nb.py search - "<assunto>"` mostram o caderno e as fontes. Confira no vault (`memory_query`) se já existe nota do assunto: se existir, não crie outra; proponha uma seção nova ou um arquivo `-2`.
2. **Gerar o conteúdo por camadas**, uma pergunta por camada (`ask`, sem `--auto-save`), sempre em pt-BR e pedindo citação das fontes:
   - **Básico:** o que é, para que serve, uma analogia do dia a dia; termos explicados uma vez.
   - **Intermediário:** como funciona por dentro, passo a passo, componentes e fluxo; um exemplo prático completo.
   - **Avançado:** limites, desempenho, segurança, versões, comparação com alternativas, onde costuma dar errado.
   - **Fixação:** 5 perguntas de revisão e o próximo passo.

   Alternativa em uma chamada só: `pull - report <nome>.md --format custom --lang pt-BR --description "<pedido com as quatro camadas acima>"`. Prefira `ask` por camada quando o caderno tiver muitas fontes, porque cada resposta fica mais profunda.
3. **Montar a nota no modelo do vault.** Leia o modelo do tipo escolhido (ele é a fonte única do formato) e distribua as camadas nas seções dele.
   - **Estudo:** Resumo curto, Em uma frase, O que é, Contexto, Como funciona por dentro, Exemplo passo a passo, Comparação, Quando usar e quando não, Onde costuma dar errado, Aprofundando, Termos, Liga com, Dúvidas, Para fixar, Próximo passo, Fontes.
   - **Artigo:** Gancho, O que você vai aprender, Pré-requisitos, O problema, Os conceitos (do básico ao novo), Como as peças se encaixam, demos com passo a passo e saída esperada (a parte avançada vem nos testes negativos e em "Onde costuma dar errado"), Conclusão, Limpeza. Comando só entra se rodou de verdade; senão `testado: false` e `[?]`.
   - **Projeto:** visão geral em `project.md` (objetivo, estado, próximos passos); depois um arquivo por assunto em `project-topic.md`: arquitetura (básico: o que é e para que serve; intermediário: componentes e fluxo; avançado: limites, segurança, operação), decisões em `decision.md`, passo a passo em `procedure.md`. Inclua `Ligações` entre eles.
4. **Gravar** na pasta da tabela acima. Com `memory_write_page` (`workspace: default`, `project: secondbrain`, `create_only: true`), o ai-memory põe um bloco de frontmatter próprio no topo, antes do frontmatter do modelo. Depois de gravar, junte os dois em um só bloco (mantenha os campos do modelo e acrescente `type`/`generated` do ai-memory) e confira com `grep -c '^---$' <nota>` (deve dar 2) (nome em inglês, kebab-case; conteúdo em português). Nome solto no `--save` já cai na pasta do assunto; nunca sobrescreve. Para mudar nota existente, `memory_patch_page`.
5. **Avisar** onde ficou, quantas linhas tem e o que ficou com `[?]`.

## Critério de "completo"

- Estudo: entre 120 e 300 linhas, com resumo curto no topo (dá para ler em 15 segundos). Artigo: 2.500 a 5.000 palavras. Projeto: cada arquivo cobre um assunto só, sem explicar de novo o que já está no estudo.
- Os três níveis aparecem, nesta ordem: básico, intermediário, avançado. Se uma camada voltou curta, pergunte de novo ao caderno com mais detalhe; não encha de texto vazio.
- Frontmatter completo do modelo escolhido, sem campo em branco e sem comentário `#` deixado do modelo.
- Fontes do caderno citadas em `[[wikilinks]]`; fonte externa com título e URL. Nada de texto bruto colado.
- `confidence: medium` por padrão; `high` só com comando ou versão conferidos no site oficial. Marque `[?]` no que o caderno não confirmou e escreva que a origem é "síntese do NotebookLM".
- Sem senha, chave ou token (o script já recusa os formatos conhecidos).

## Regras

- Cada `ask` gasta cota (~50/dia no plano grátis): faça as 3 ou 4 camadas, não mais, e confirme com o usuário se o assunto pedir muitas perguntas.
- Mostre ao usuário um resumo do que vai gravar (pasta, nome, seções) e só grave depois do "sim", exceto se o pedido já mandou gravar.
- O vault é a fonte da verdade: a síntese do NotebookLM não vira conhecimento durável sem a revisão do usuário.
