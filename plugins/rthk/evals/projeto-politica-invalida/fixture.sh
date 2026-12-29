#!/usr/bin/env bash
set -euo pipefail
dir=.rethinking/projects/p-20261228-ab12
mkdir -p "$dir" .claude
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
cat > .claude/rthk.json <<'JSON'
{ "autonomy": 1, "budget": { "dispatchesPerDelegation": 12 },
JSON
