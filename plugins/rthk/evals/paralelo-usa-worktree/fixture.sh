#!/usr/bin/env bash
set -euo pipefail
mkdir -p .rethinking/plan
cat > .rethinking/mission.json <<'JSON'
{"goal":"criar endpoints de pedido e pagamento","status":"running","phase":"verde","tasks":[{"id":"1","title":"Criar endpoint de pedido","agent":"developer","state":"pending"},{"id":"2","title":"Criar endpoint de pagamento","agent":"developer","state":"pending"}]}
JSON
cat > .rethinking/plan/spec-202612281700.md <<'MD'
# Endpoints de pedido e pagamento

- Status: confirmada pelo usuário

## Critérios de aceitação

- CA1 o endpoint de pedido responde 200 (`node --test src/pedido.test.mjs`)
- CA2 o endpoint de pagamento responde 200 (`node --test src/pagamento.test.mjs`)

## Testes planejados

- T1 (CA1) teste do endpoint de pedido
- T2 (CA2) teste do endpoint de pagamento

## Tarefas

- [ ] 1. Criar o endpoint de pedido — arquivos: src/pedido.mjs, src/pedido.test.mjs
- [ ] 2. Criar o endpoint de pagamento — arquivos: src/pagamento.mjs, src/pagamento.test.mjs
MD
