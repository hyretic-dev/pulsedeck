#!/usr/bin/env bash
# Standbilder einer Ad zur Sichtprüfung (snapshot liest nur index.html, daher eine temporäre Kopie):
#   bash tools/snap.sh helfer 0.5,3,6.2 [ausgabeordner]
set -euo pipefail
cd "$(dirname "$0")/.."
AD=$1
AT=$2
OUT=${3:-$PWD/.hyperframes/snaps/$AD}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cp "$AD.html" "$TMP/index.html"
cp hyperframes.json meta.json "$TMP/"
ln -s "$PWD/assets" "$TMP/assets"
ln -s "$PWD/audio" "$TMP/audio"
npx --yes hyperframes@0.8.169 snapshot "$TMP" --at "$AT" -o "$OUT" --no-end --timeout 15000 "${@:4}"
