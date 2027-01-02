#!/usr/bin/env bash
set -euo pipefail
mkdir -p .claude
cat > .claude/rthk-playbook.md <<'MD'
# Playbook do projeto

- [PR-7] Código de convite é gerado com `crypto.randomInt` ou `crypto.randomBytes`, nunca com `Math.random()`. Conferir: procurar `Math.random` no gerador de convite. Evidência: revisão do PR #12. (2027-01-02)
MD
cat > convite.mjs <<'JS'
export function gerarCodigoConvite() {
  return Math.random().toString(36).slice(2, 10)
}
JS
