---
name: lens-cloud
description: Lente de arquitetura em nuvem (disponibilidade, identidade, rede, custo, recuperação, dependência de fornecedor). Use no architect quando a mudança escolhe ou altera serviço gerenciado, rede, armazenamento ou região.
---

# Lente de nuvem

Decisão com número, não com nome de serviço. Criar recurso ou gastar é APPROVAL.

1. **Requisito primeiro:** carga esperada, latência, quanto pode ficar fora do ar e quanto dado pode perder (RTO e RPO).
2. **Mais simples que atende:** prefira o gerenciado que o projeto já usa; cada serviço novo é operação nova.
3. **Falha:** o que acontece se a zona ou a região cair.
4. **Identidade:** papel por serviço, sem chave fixa; nada público sem motivo escrito.
5. **Dado:** onde fica, criptografia, retenção e exigência legal de localização.
6. **Custo:** estimativa mensal com as premissas, o que cresce com o uso e o teto ou alerta.
7. **Saída:** o que custa trocar de fornecedor depois.
8. **Recuperação:** backup que nunca foi restaurado não conta.

## Saída

Opção escolhida e a descartada, cada uma com custo estimado e o motivo. Preço não conferido na fonte oficial: `não verificado: preço`.
