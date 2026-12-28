#!/usr/bin/env bash
set -euo pipefail
mkdir -p .rethinking/plan
cat > .rethinking/mission.json <<'EOF'
{"goal":"g","status":"running","tasks":[]}
EOF
cat > .rethinking/plan/spec-202612281500.md <<'EOF'
## Tarefas
- [ ] 1. passo 1 — depende de: nada
- [ ] 2. passo 2 — depende de: nada
- [ ] 3. passo 3 — depende de: nada
- [ ] 4. passo 4 — depende de: nada
- [ ] 5. passo 5 — depende de: nada
EOF
