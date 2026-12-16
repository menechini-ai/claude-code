# Checklist por tipo de mudança

Leia só as seções que a mudança toca. Cada pergunta deve virar um achado confirmado, um "sem achado" ou um `não verificado`.

## Comandos e entrada externa
- Algum argumento, nome de arquivo ou texto externo entra num comando de shell sem aspas ou sem lista de argumentos separada?
- Um caminho recebido é resolvido e conferido contra a pasta permitida (`..`, link simbólico, caminho absoluto)?
- Texto externo entra em SQL, regex, expressão ou template sem escape?

## Segredos
- Há chave, token, senha ou URL com credencial no código, em teste, fixture, log ou mensagem de erro?
- Variável de ambiente sensível vai para processo filho, log ou saída do painel?
- Arquivo de segredo (`.env`, `*.pem`, `*.key`, `id_rsa*`) pode ser lido ou escrito pela mudança?

## Permissões e agentes
- A mudança dá `Bash`, `Write` ou rede a um agente que só precisava ler?
- O texto do agente diz o que é permitido quando recebe `Bash`?
- Existe forma de apagar arquivo ou de empurrar para `main` ou `develop` sem passar pelo guarda de gitflow?

## Hooks e código que roda sozinho
- O hook falha para o lado seguro? Um hook de bloqueio sem `.catch` deixa a ação passar quando ele quebra.
- O hook depende de texto do comando, de variável ou de arquivo que o usuário controla?
- O que ele grava em disco, e fica fora do Git (`.rethinking/`)?

## Texto que chega a um modelo
- Conteúdo não confiável (página, issue, arquivo de terceiro, saída de ferramenta) é colocado no prompt como se fosse instrução?
- O modelo que lê esse conteúdo tem ferramenta com poder de agir (escrever, rodar comando, enviar rede)?
- A saída do modelo é executada ou gravada sem validação?

## Dependências e CI
- Dependência nova: origem, mantenedor, versão fixada, scripts de instalação.
- Workflow novo ou alterado: permissões do token, ação de terceiro sem versão fixa, segredo exposto a PR de fora.

## Dados e privacidade
- A mudança envia dado pessoal ou conteúdo do projeto para serviço externo?
- Há dado pessoal em texto, teste ou descrição de PR?

## Disponibilidade e custo
- Laço, retry ou geração de agentes sem limite? Em plano com cota, trate gasto sem teto como risco.
