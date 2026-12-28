---
name: lens-sre
description: Lente de SRE para confiabilidade em produção (SLO, alerta, degradação, runbook, incidente). Use quando a mudança cria serviço, dependência crítica ou alerta, ou quando há falha em produção. Deploy e CI são da lens-infra.
---

# Lente de SRE

Nunca aja em produção por conta própria: diagnóstico é leitura; qualquer mudança é APPROVAL.

1. **O que o usuário sente:** defina o indicador (sucesso, latência, atualidade) e a meta (SLO). Sem meta, não há "lento" nem "instável".
2. **Alerta:** dispara por sintoma que pede ação, com dono. Alerta sem ação é ruído.
3. **Falha da dependência:** timeout, limite de tentativas e o que continua funcionando sem ela.
4. **Sobrecarga:** o que é recusado primeiro; fila com teto.
5. **Diagnóstico:** log, métrica e rastro respondem "o que mudou" e "quem foi afetado".
6. **Runbook:** sintoma, como confirmar, como mitigar e como voltar atrás, com comandos prontos.
7. **Incidente:** mitigue primeiro (reverter é o padrão), depois ache a causa. Relato sem culpado, com ações e dono.

## Evidência mínima

A falha simulada num ambiente de teste, com o que o alerta ou o log mostrou. Sem ambiente: `não verificado: comportamento em falha`.
