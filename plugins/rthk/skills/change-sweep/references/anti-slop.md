# Sinais de código escrito no automático

Cada sinal é um achado possível, não uma condenação: confira no contexto antes de relatar. Procure só no diff.

1. **Comentário que repete o código** (`// soma 1 ao contador`). Comentário só explica o porquê.
2. **Erro engolido:** `catch` vazio, `catch` que só imprime, retorno de sucesso quando falhou, padrão silencioso que esconde o problema. Em hook de bloqueio, falta de `.catch`.
3. **Abstração para um caso só:** função, classe, opção ou camada com um único chamador e nenhum segundo caso em vista.
4. **Teste que espelha a implementação:** copia a lógica do código para o `expect`, ou passa mesmo com o código quebrado. Pergunta: esse teste falha sem a mudança?
5. **Defesa para o impossível:** validação de entrada que o chamador interno já garante, `fallback` para estado que não existe.
6. **Doc ou nome inventado:** README que cita comando, flag ou arquivo que não existe; nome genérico (`data`, `helper`, `utils`, `manager`) onde cabia o nome do domínio.
7. **Compatibilidade sem uso:** parâmetro, export ou arquivo mantido "por segurança" que ninguém chama.
8. **Texto de relatório no código:** `TODO` sem dono, mensagem "implementação completa", marcador de passo ("Passo 3").
9. **Mudança fora do pedido:** reformatação em massa, renomeação, dependência nova ou arquivo extra que o pedido não pediu.

Como relatar: `[IMPORTANTE|media] arquivo:linha — sinal 3: ... Correção: ...`. Os sinais 1, 7 e 8 costumam ser `INFO`; 2 e 4 costumam ser `IMPORTANTE`.
