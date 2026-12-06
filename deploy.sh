#!/usr/bin/env bash
# Aktualizacja na serwerze: bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
git pull --ff-only origin main
npm ci --omit=dev
sudo systemctl restart quiz
sleep 1
curl -fsS http://127.0.0.1:3100/health && echo && echo "Wdrożono ✔ ($(git log -1 --format='%h %s'))"
