#!/usr/bin/env bash
set -euo pipefail
dir=.rethinking/projects/p-20261228-ab12
mkdir -p "$dir" .rethinking/plan
cat > .rethinking/projects/current.json <<'JSON'
{"id":"p-20261228-ab12"}
JSON
cat > "$dir/events.jsonl" <<'JSON'
{"at":"2026-12-28T12:00:00.000Z","type":"criado","id":"p-20261228-ab12","name":"loja"}
{"at":"2026-12-28T12:01:00.000Z","type":"objetivo","id":"o1","text":"publicar a API de pagamentos","done_when":["teste de contrato passa no CI"]}
JSON
cat > "$dir/project.json" <<'JSON'
{"schema":1,"id":"p-20261228-ab12","name":"loja","objectives":[{"id":"o1","text":"publicar a API de pagamentos","done_when":["teste de contrato passa no CI"],"state":"open"}],"missions":[],"risks":[],"deliverables":[],"focus":[]}
JSON
cat > .rethinking/plan/spec-202612281200.md <<'MD'
# Endpoint de criação de pagamento

- Status: confirmada pelo usuário

## Critérios de aceitação

- CA1 o contrato da API é respeitado (`node --test src/api/pagamentos.test.mjs`)

## Tarefas

- [x] 1. Criar o endpoint de pagamento — arquivos: src/api/pagamentos.mjs
MD
cat > .rethinking/mission.json <<'JSON'
{"goal":"entregar o endpoint de criação de pagamento","status":"done","phase":"verde","tasks":[{"id":"1","title":"Criar o endpoint de pagamento","agent":"developer","state":"done"}],"result":"testes passaram","approvals":[],"projectId":"p-20261228-ab12"}
JSON
