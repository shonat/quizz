#!/usr/bin/env bash
# Autowdrażanie: uruchamiane co minutę przez quiz-autodeploy.timer.
# Gdy na GitHubie (main) jest nowa wersja, wdraża ją – ale nie w trakcie gry.
set -uo pipefail
cd "$(dirname "$0")/.."
export PATH="$(dirname "$(command -v node 2>/dev/null || echo /usr/bin/node)"):$PATH"

git fetch -q origin main || { echo "Nie udało się pobrać z GitHuba"; exit 0; }
LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse origin/main)"
[ "$LOCAL" = "$REMOTE" ] && exit 0

# Ktoś gra? Odkładamy (najdłużej 3 godziny od wykrycia nowej wersji).
STAMP=/tmp/quiz-autodeploy-waiting
HEALTH="$(curl -fsS --max-time 5 http://127.0.0.1:3100/health || echo '{}')"
if echo "$HEALTH" | grep -q '"busy":true'; then
  [ -f "$STAMP" ] || date +%s > "$STAMP"
  WAITED=$(( $(date +%s) - $(cat "$STAMP") ))
  if [ "$WAITED" -lt 10800 ]; then
    echo "Nowa wersja ${REMOTE:0:7} czeka – trwa gra (${WAITED}s)"
    exit 0
  fi
  echo "Gra trwa ponad 3 h – wdrażam mimo to"
fi
rm -f "$STAMP"

echo "Wdrażam ${LOCAL:0:7} → ${REMOTE:0:7}: $(git log -1 --format=%s origin/main)"
bash ./deploy.sh
