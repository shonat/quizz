#!/usr/bin/env bash
# Autowdrażanie: uruchamiane przez GitHub Actions (SSH) po każdym pushu do main
# oraz zapasowo co minutę przez quiz-autodeploy.timer (jeśli włączony).
# Gdy na GitHubie (main) jest nowa wersja, wdraża ją – ale nie w trakcie gry.
set -uo pipefail
cd "$(dirname "$0")/.."
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh" >/dev/null; fi

# Jedno wdrożenie naraz (Actions i timer mogą się spotkać)
exec 9>/tmp/quiz-autodeploy.lock
flock -w 180 9 || { echo "Inne wdrożenie trwa zbyt długo"; exit 1; }

git fetch -q origin main || { echo "Nie udało się pobrać z GitHuba"; exit 0; }
LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse origin/main)"
if [ "$LOCAL" = "$REMOTE" ]; then echo "Aktualna wersja ${LOCAL:0:7} – nic do zrobienia"; exit 0; fi

# Ktoś gra? Odkładamy (najdłużej 3 godziny od wykrycia nowej wersji).
STAMP=/tmp/quiz-autodeploy-waiting
HEALTH="$(curl -fsS --max-time 5 http://127.0.0.1:3100/health || echo '{}')"
if echo "$HEALTH" | grep -q '"busy":true'; then
  [ -f "$STAMP" ] || date +%s > "$STAMP"
  WAITED=$(( $(date +%s) - $(cat "$STAMP") ))
  if [ "$WAITED" -lt 10800 ]; then
    echo "Nowa wersja ${REMOTE:0:7} czeka – trwa gra (${WAITED}s). Wdroży ją timer po grze albo: bash deploy.sh"
    exit 0
  fi
  echo "Gra trwa ponad 3 h – wdrażam mimo to"
fi
rm -f "$STAMP"

echo "Wdrażam ${LOCAL:0:7} → ${REMOTE:0:7}: $(git log -1 --format=%s origin/main)"
bash ./deploy.sh
