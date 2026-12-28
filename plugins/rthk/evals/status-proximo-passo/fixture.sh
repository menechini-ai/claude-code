#!/usr/bin/env bash
set -euo pipefail
mkdir -p .rethinking/missions/20261228140000
cat > .rethinking/mission.json <<'EOF'
{"goal": "favoritos", "status": "running", "tasks": [{"id": "1", "title": "migrar o esquema", "agent": "developer", "state": "done"}, {"id": "2", "title": "criar o endpoint", "agent": "developer", "state": "pending", "depends": ["1"]}, {"id": "3", "title": "criar o botão", "agent": "developer", "state": "pending", "depends": ["2"]}]}
EOF
