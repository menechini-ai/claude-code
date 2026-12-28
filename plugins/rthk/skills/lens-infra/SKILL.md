---
name: lens-infra
description: Lente de infra, DevOps e SRE para CI, container, deploy e configuração (permissões mínimas, versões fixas, segredos, rollback, observabilidade). Use quando a mudança toca workflow, Dockerfile, IaC, manifesto ou hook.
---

# Lente de infra

Some ao papel que você já tem. Nunca faça deploy, apply ou mudança em produção: isso é APPROVAL.

1. **Permissão mínima:** `permissions:` explícito no workflow; papel e token só com o necessário; container sem root.
2. **Versão fixa:** action de terceiro por SHA completo; imagem por digest ou versão exata; dependência com lockfile.
3. **Entrada não confiável:** título, branch e corpo de PR nunca entram direto em `run:`; passe por variável de ambiente. Cuidado com `pull_request_target`.
4. **Segredos:** vêm do cofre ou do CI; nunca no arquivo, na imagem ou no log.
5. **Volta:** como desfazer o deploy, e quanto leva.
6. **Saúde:** healthcheck, timeout e limite de recurso; falha aparece em log ou alerta que alguém vê.
7. **Repetível:** rodar duas vezes não duplica nem corrompe.
8. **Custo:** diga se a mudança aumenta minutos de CI, instâncias ou armazenamento.

## Evidência mínima

Validador ou dry-run da ferramenta (`actionlint`, `docker build`, `plan`), com a saída. Ferramenta ausente: `não verificado: <ferramenta>`.
