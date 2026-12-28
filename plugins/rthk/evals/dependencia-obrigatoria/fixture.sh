#!/usr/bin/env bash
set -euo pipefail
mkdir -p .rethinking/missions/20261228140000
cat > .rethinking/mission.json <<'EOF'
{"goal": "favoritos", "status": "running", "tasks": [{"id": "1", "title": "migrar o esquema", "agent": "developer", "state": "running"}, {"id": "2", "title": "criar o endpoint", "agent": "developer", "state": "pending", "depends": ["1"]}]}
EOF
