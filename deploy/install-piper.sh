#!/usr/bin/env bash
# Lektor (Piper TTS): jednorazowa instalacja na serwerze, bez sudo, do katalogu vendor/ (poza gitem).
# Użycie: bash deploy/install-piper.sh [darkman|gosia|mc_speech]   (domyślnie darkman – głos męski)
set -euo pipefail
cd "$(dirname "$0")/.."
VOICE="${1:-darkman}"
case "$(uname -m)" in
  x86_64) ARCH=x86_64 ;;
  aarch64|arm64) ARCH=aarch64 ;;
  *) echo "Nieobsługiwany procesor: $(uname -m)"; exit 1 ;;
esac

mkdir -p vendor/voices
if [ ! -x vendor/piper/piper ]; then
  echo "Pobieram Piper ($ARCH)…"
  curl -fsSL "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_${ARCH}.tar.gz" | tar xz -C vendor
fi

NAME="pl_PL-${VOICE}-medium"
BASE="https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/pl/pl_PL/${VOICE}/medium/${NAME}"
if [ ! -f "vendor/voices/${NAME}.onnx" ]; then
  echo "Pobieram głos ${NAME}…"
  curl -fsSL -o "vendor/voices/${NAME}.onnx" "${BASE}.onnx"
  curl -fsSL -o "vendor/voices/${NAME}.onnx.json" "${BASE}.onnx.json"
fi

# wybrany głos zapisujemy w .env
touch .env
sed -i '/^PIPER_MODEL=/d' .env
echo "PIPER_MODEL=$(pwd)/vendor/voices/${NAME}.onnx" >> .env

echo "Test…"
START=$(date +%s%N)
echo "Witajcie w grze TomGizz! Pierwsze pytanie: w którym roku Polska wstąpiła do Unii Europejskiej?" \
  | vendor/piper/piper --model "vendor/voices/${NAME}.onnx" --output_file /tmp/tomgizz-test.wav 2>/dev/null
echo "Plik testowy: $(du -h /tmp/tomgizz-test.wav | cut -f1), czas generowania: $(( ($(date +%s%N) - START) / 1000000 )) ms"

sudo systemctl restart quiz
sleep 2
journalctl -u quiz -n 5 --no-pager | grep -o "lektor: .*" || true
echo "Lektor gotowy ✔ (głos: ${VOICE})"
