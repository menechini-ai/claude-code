# Coleções do NotebookLM

> Rode os comandos dentro da pasta da skill (`cd` para a pasta do `SKILL.md`); os caminhos `scripts/nb.py` são relativos a ela.

Coleção é um grupo de cadernos no nível da conta (parecido com uma pasta). Um caderno fica em **uma só** coleção: adicionar a outra o move. Remover da coleção não apaga o caderno.

## Regra do agente (obrigatória)

Todo caderno novo precisa terminar numa coleção. Quando o `sync --create` ou o `add --create` criar um caderno, a saída traz uma destas linhas:

- `Coleção: '<caderno>' entrou em '<coleção>'`: a pasta estava mapeada em `[colecoes]` e a coleção existe. Nada a perguntar; só informe ao usuário.
- `COLEÇÃO PENDENTE`: nenhuma coleção existente casa com o caderno. **Antes de qualquer outra ação, pergunte ao usuário** (AskUserQuestion) se ele quer **adicionar a uma coleção que já existe** ou **criar uma nova**. Ofereça como primeira opção a coleção existente mais parecida (com "(Recomendada)") e, como outra, criar uma nova com um nome curto sugerido. Nunca crie coleção nem mova caderno sem a resposta.

Depois da resposta:

```bash
python3 scripts/nb.py colecao add "Study: Gopher" "SRE"               # em uma que já existe
python3 scripts/nb.py colecao add "Study: Gopher" "Cloud" --create    # cria e adiciona
```

Sem `--create`, nome de coleção inexistente é erro, de propósito: quem decide criar é o usuário.

## Ver o estado

```bash
python3 scripts/nb.py colecao list        # coleções, os cadernos de cada uma e os sem coleção
python3 scripts/nb.py colecao pendentes   # só os cadernos que não estão em nenhuma coleção
```

Cadernos sem coleção na lista também pedem a pergunta acima, uma vez por caderno (ou uma só para o grupo, se o usuário preferir).

## Mapa automático (`[colecoes]`)

No `~/.config/ndbrain/config.toml` (arquivo do usuário, fora do repositório), a tabela liga uma pasta do vault a uma coleção. Vale o prefixo mais específico, então `study/ai` cobre `study/ai/rag`:

```toml
[colecoes]
"study/ai" = "AI"
"study/sre" = "SRE"
"study/kubernetes" = "DevOps"
"study/security" = "Security"
```

- Só funciona se a coleção já existir; se o mapa aponta para uma que não existe, o agente pergunta se deve criá-la.
- Pasta sem mapa cai no `COLEÇÃO PENDENTE`: o ndbrain nunca adivinha.
- O `add --create` não conhece a pasta, então ele sempre cai no `COLEÇÃO PENDENTE`.
