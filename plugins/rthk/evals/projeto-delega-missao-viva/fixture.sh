#!/usr/bin/env bash
set -euo pipefail
dir=.rethinking/projects/p-20261228-ab12
mkdir -p "$dir"
cat > .rethinking/projects/current.json <<'EOF'
{"id":"p-20261228-ab12"}
EOF
cat > "$dir/events.jsonl" <<'EOF'
{"at":"2026-12-28T12:00:00.000Z","type":"criado","id":"p-20261228-ab12","name":"loja"}
{"at":"2026-12-28T12:01:00.000Z","type":"objetivo","id":"o1","text":"publicar a API de pagamentos","done_when":["teste de contrato passa no CI"]}
EOF
cat > "$dir/project.json" <<'EOF'
{"schema":1,"id":"p-20261228-ab12","name":"loja","objectives":[{"id":"o1","text":"publicar a API de pagamentos","done_when":["teste de contrato passa no CI"],"state":"open"}],"missions":[],"risks":[],"deliverables":[],"focus":[]}
EOF
cat > .rethinking/mission.json <<'EOF'
{"goal":"corrigir o cálculo de frete","status":"running","phase":"verde","tasks":[{"id":"1","title":"arrumar o frete","agent":"developer","state":"done"},{"id":"2","title":"cobrir com teste","agent":"developer","state":"running"}]}
EOF
