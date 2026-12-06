#!/usr/bin/env bash
# Ręczna aktualizacja na serwerze: bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
OLD_LOCK="$(git rev-parse HEAD:package-lock.json)"
git pull --ff-only origin main
if [ "$OLD_LOCK" != "$(git rev-parse HEAD:package-lock.json)" ] || [ ! -d node_modules ]; then
  npm ci --omit=dev
fi
sudo systemctl restart quiz
sleep 2
curl -fsS http://127.0.0.1:3100/health && echo && echo "Wdrożono ✔ ($(git log -1 --format='%h %s'))"
