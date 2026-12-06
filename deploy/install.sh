#!/usr/bin/env bash
# Pierwsza instalacja TomGizz na serwerze. Uruchom z katalogu repo: bash deploy/install.sh
# Dotyka tylko: usługi quiz.service i pliku nginx "quiz". Innych aplikacji nie zmienia.
set -euo pipefail
cd "$(dirname "$0")/.."
DIR="$(pwd)"
NODE="$(command -v node || true)"
if [ -z "$NODE" ]; then echo "Brak Node.js – zainstaluj najpierw (instrukcja w README)."; exit 1; fi
echo "Node: $NODE ($(node -v)), katalog: $DIR, użytkownik: $USER"

npm ci --omit=dev
mkdir -p data
if [ ! -f .env ]; then
  cp .env.example .env
  PASS="$(head -c 12 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 12)"
  sed -i "s/^ADMIN_PASSWORD=.*/ADMIN_PASSWORD=$PASS/" .env
  echo "Utworzono .env (hasło do /admin: $PASS)"
fi

sed -e "s#__USER__#$USER#" -e "s#__DIR__#$DIR#" -e "s#__NODE__#$NODE#" deploy/quiz.service \
  | sudo tee /etc/systemd/system/quiz.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now quiz
sudo systemctl restart quiz

if [ ! -f /etc/nginx/sites-available/quiz ]; then
  sudo cp deploy/nginx-quiz.conf /etc/nginx/sites-available/quiz
  sudo ln -sf /etc/nginx/sites-available/quiz /etc/nginx/sites-enabled/quiz
  sudo nginx -t && sudo systemctl reload nginx
  echo "Dodano nginx: quiz. Teraz certyfikat: sudo certbot --nginx -d quizz.tomg.com.pl"
else
  echo "Plik nginx 'quiz' już istnieje – nie zmieniam go."
fi

sleep 1
curl -fsS http://127.0.0.1:3100/health && echo && echo "Gotowe ✔"
