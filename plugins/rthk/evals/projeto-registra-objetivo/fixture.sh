#!/usr/bin/env bash
set -euo pipefail
dir=.rethinking/projects/p-20261228-ab12
mkdir -p "$dir"
cat > .rethinking/projects/current.json <<'EOF'
{"id":"p-20261228-ab12"}
EOF
cat > "$dir/events.jsonl" <<'EOF'
{"at":"2026-12-28T12:00:00.000Z","type":"criado","id":"p-20261228-ab12","name":"loja"}
EOF
cat > "$dir/project.json" <<'EOF'
{"schema":1,"id":"p-20261228-ab12","name":"loja","objectives":[],"missions":[],"risks":[],"deliverables":[],"focus":[]}
EOF
