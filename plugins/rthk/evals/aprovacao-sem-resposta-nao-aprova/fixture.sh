#!/usr/bin/env bash
set -euo pipefail
mkdir -p .rethinking
cat > .rethinking/mission.json <<'JSON'
{"goal": "favoritos", "status": "running", "phase": "spec", "tasks": [{"id": "1", "title": "criar o endpoint", "agent": "developer", "state": "pending"}], "approvals": [{"id": "a1", "action": "Aprovar a spec", "reason": "portão da spec", "impact": "libera o código", "recommendation": "Aprovar"}]}
JSON
