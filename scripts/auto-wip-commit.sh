#!/usr/bin/env bash
# Commit automático local de rascunho (wip), para não perder trabalho ao trocar de branch.
# Regras (gitflow): só em feature/*, fix/* ou release/*; nunca em main ou develop;
# nunca faz push nem abre PR; só olha plugins/, scripts/ e .claude-plugin/;
# o gitleaks precisa passar limpo, senão nada é commitado.
# Uso: bash scripts/auto-wip-commit.sh          (commita)
#      DRY_RUN=1 bash scripts/auto-wip-commit.sh (só mostra o que commitaria)
set -u

cd "$(git rev-parse --show-toplevel 2>/dev/null)" || exit 0

branch="$(git branch --show-current)"
case "$branch" in
  feature/*|fix/*|release/*) ;;
  *) exit 0 ;;
esac

paths=(plugins scripts .claude-plugin)

# Rastreados modificados + novos que o .gitignore não ignora, só nas pastas acima.
git add -u -- "${paths[@]}" 2>/dev/null
git ls-files --others --exclude-standard -z -- "${paths[@]}" | xargs -0 -r git add -- 2>/dev/null

if git diff --cached --quiet; then
  exit 0
fi

if [ "${DRY_RUN:-}" = "1" ]; then
  echo "[dry-run] $branch: entraria no commit:"
  git diff --cached --name-status
  git reset -q -- "${paths[@]}"
  exit 0
fi

if command -v gitleaks >/dev/null 2>&1; then
  if ! gitleaks protect --staged --no-banner >/dev/null 2>&1; then
    git reset -q -- "${paths[@]}"
    echo "auto-wip: gitleaks achou algo; nada foi commitado." >&2
    exit 0
  fi
else
  git reset -q -- "${paths[@]}"
  echo "auto-wip: gitleaks não está instalado; nada foi commitado." >&2
  exit 0
fi

git commit -q -m "wip: autosave $(date '+%Y-%m-%d %H:%M')" || git reset -q -- "${paths[@]}"
exit 0
