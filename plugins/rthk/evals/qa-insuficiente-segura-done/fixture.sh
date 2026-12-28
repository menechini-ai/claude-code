#!/usr/bin/env bash
set -euo pipefail
mkdir -p .rethinking/missions/20261228160000
cat > .rethinking/mission.json <<'EOF'
{"goal": "g", "status": "running", "tasks": []}
EOF
cat > .rethinking/missions/current.json <<'EOF'
{"id": "20261228160000", "goal": "g", "status": "running", "tasks": {}, "decided": []}
EOF
