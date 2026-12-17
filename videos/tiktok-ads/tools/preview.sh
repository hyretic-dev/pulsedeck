#!/usr/bin/env bash
# Öffnet eine Ad im HyperFrames-Studio. Das Studio zeigt nur index.html, daher eine Kopie in einem Temp-Ordner
# (Assets und Audio verlinkt, Änderungen an der Ad danach neu starten).
#   bash tools/preview.sh helfer|wiki|nummer
set -euo pipefail
cd "$(dirname "$0")/.."
AD=${1:?Ad angeben: helfer, wiki oder nummer}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cp "$AD.html" "$TMP/index.html"
cp hyperframes.json meta.json "$TMP/"
ln -s "$PWD/assets" "$TMP/assets"
ln -s "$PWD/audio" "$TMP/audio"
npx --yes hyperframes@0.8.169 preview "$TMP" --foreground
