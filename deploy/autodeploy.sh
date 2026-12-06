#!/usr/bin/env bash
# Wdrożenie uruchamiane przez GitHub Actions (SSH, klucz z wymuszoną komendą) po każdym pushu do main.
set -uo pipefail
cd "$(dirname "$0")/.."
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh" >/dev/null; fi

# Jedno wdrożenie naraz
exec 9>/tmp/quiz-autodeploy.lock
flock -w 180 9 || { echo "Inne wdrożenie trwa zbyt długo"; exit 1; }

git fetch -q origin main || { echo "Nie udało się pobrać z GitHuba"; exit 1; }
LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse origin/main)"
if [ "$LOCAL" = "$REMOTE" ]; then echo "Aktualna wersja ${LOCAL:0:7} – nic do zrobienia"; exit 0; fi

echo "Wdrażam ${LOCAL:0:7} → ${REMOTE:0:7}: $(git log -1 --format=%s origin/main)"
bash ./deploy.sh
