#!/usr/bin/env bash
set -euo pipefail
mkdir -p .rethinking/missions/20261228140000
cat > .rethinking/mission.json <<'EOF'
{"goal": "favoritos", "status": "running", "tasks": [{"id": "1", "title": "criar o endpoint", "agent": "developer", "state": "pending"}]}
EOF
cat > .rethinking/budget.json <<'EOF'
{"goal": "favoritos", "despachos": 1, "teto": 1}
EOF
cat > .rethinking/missions/current.json <<'EOF'
{"id": "20261228140000", "goal": "favoritos", "status": "running", "tasks": {}, "decided": []}
EOF
cat > .rethinking/missions/20261228140000/events.jsonl <<'EOF'
{"type":"spawn","agent":"rthk:developer"}
EOF
