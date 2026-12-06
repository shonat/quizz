#!/usr/bin/env bash
# Jednorazowo włącza autowdrażanie: bash deploy/install-autodeploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DIR="$(pwd)"
sudo -n true 2>/dev/null || { echo "Potrzebne sudo bez hasła dla $USER (na OCI jest domyślnie)"; exit 1; }
for f in quiz-autodeploy.service quiz-autodeploy.timer; do
  sed -e "s#__USER__#$USER#" -e "s#__DIR__#$DIR#g" "deploy/$f" | sudo tee "/etc/systemd/system/$f" >/dev/null
done
sudo systemctl daemon-reload
sudo systemctl enable --now quiz-autodeploy.timer
echo "Autowdrażanie włączone ✔"
systemctl list-timers quiz-autodeploy.timer --no-pager | head -3
