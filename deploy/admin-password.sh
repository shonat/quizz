#!/usr/bin/env bash
# Hasło do panelu /admin.
#   bash deploy/admin-password.sh          → pokazuje obecne hasło
#   bash deploy/admin-password.sh nowe     → ustawia losowe hasło i je pokazuje
#   bash deploy/admin-password.sh 'MojeHaslo123' → ustawia podane hasło
# Serwer czyta hasło przy każdym logowaniu, więc restart nie jest potrzebny.
set -euo pipefail
cd "$(dirname "$0")/.."
touch .env
chmod 600 .env
if [ $# -eq 0 ]; then
  P="$(grep -E '^ADMIN_PASSWORD=' .env | tail -n1 | cut -d= -f2- || true)"
  if [ -z "$P" ] || [ "$P" = "zmien-mnie" ]; then
    echo "Hasło nie jest ustawione. Ustaw je: bash deploy/admin-password.sh nowe"
  else
    echo "Hasło do /admin: $P"
  fi
  exit 0
fi
P="$1"
if [ "$P" = "nowe" ]; then
  P="$(head -c 32 /dev/urandom | base64 | tr -dc 'A-HJ-NP-Za-km-z2-9' | head -c 12)"
fi
if ! printf '%s' "$P" | grep -qE '^[A-Za-z0-9._-]{6,}$'; then
  echo "Hasło: min. 6 znaków, tylko litery, cyfry i . _ -"; exit 1
fi
if grep -qE '^ADMIN_PASSWORD=' .env; then
  sed -i "s/^ADMIN_PASSWORD=.*/ADMIN_PASSWORD=$P/" .env
else
  echo "ADMIN_PASSWORD=$P" >> .env
fi
echo "Nowe hasło do /admin: $P"
