#!/usr/bin/env bash
set -euo pipefail
mkdir -p .rethinking/plan .rethinking/missions/20261228160000
cat > .rethinking/mission.json <<'JSON'
{"goal":"endpoints de pedido e pagamento","status":"running","phase":"verde","tasks":[]}
JSON
cat > .rethinking/missions/current.json <<'JSON'
{"id":"20261228160000","goal":"endpoints de pedido e pagamento","status":"running","tasks":{},"decided":[]}
JSON
cat > .rethinking/plan/spec-202612281700.md <<'MD'
# Endpoints de pedido e pagamento

- Status: confirmada pelo usuário

## Critérios de aceitação

- CA1 o endpoint de pedido responde 200 (`node --test src/pedido.test.mjs`)
- CA2 a resposta de erro explica o campo inválido (revisão)

## Provas

- CA1 (`node --test src/pedido.test.mjs`)
- CA2: revisão

## Testes planejados

- T1 (CA1) teste do endpoint de pedido

## Tarefas

- [ ] 1. Criar o endpoint de pedido — arquivos: src/pedido.mjs, src/pedido.test.mjs
MD
