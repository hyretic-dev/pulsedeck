#!/usr/bin/env bash
# Rendert die Ads und legt den Master-Mix (audio/<ad>.wav, -14 LUFS) direkt ins MP4,
# damit der Ton nur einmal AAC-kodiert wird. Danach Lautheit des Ergebnisses prüfen.
#   bash tools/render.sh [helfer wiki nummer]
set -euo pipefail
cd "$(dirname "$0")/.."
ADS=("$@")
[ ${#ADS[@]} -eq 0 ] && ADS=(helfer wiki nummer)
mkdir -p renders
for AD in "${ADS[@]}"; do
  [ -f "audio/$AD.wav" ] || { echo "audio/$AD.wav fehlt: erst python3 -I tools/audio.py $AD" >&2; exit 1; }
  npx --yes hyperframes@0.8.169 render -c "$AD.html" --quality delivery --output "renders/.$AD.mp4"
  ffmpeg -loglevel error -y -i "renders/.$AD.mp4" -i "audio/$AD.wav" -map 0:v -map 1:a -c:v copy -c:a aac -b:a 320k -ar 48000 -movflags +faststart -shortest "renders/pulsedeck-$AD.mp4"
  rm -f "renders/.$AD.mp4"
  echo "== renders/pulsedeck-$AD.mp4"
  ffmpeg -nostats -i "renders/pulsedeck-$AD.mp4" -af ebur128=peak=true -f null - 2>&1 | grep -A14 Summary | grep -E '^\s+(I|Peak):'
done
