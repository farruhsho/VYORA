#!/usr/bin/env bash
# Rebuilds masters, sheets and everything in ../export. Run from the repository root, in Git Bash.
set -euo pipefail
D=brand/directions/vertical-cut
node $D/source/build.mjs && node $D/source/sheets.mjs
for n in main secondary symbol wordmark monogram horizontal vertical; do
  node brand/tools/export.mjs $D/svg/$n-dark.svg $D/svg/$n-light.svg $D/svg/$n-mono-white.svg $D/svg/$n-mono-black.svg --out $D/export/$n --png 512,2048
done
node brand/tools/export.mjs $D/svg/app-icon.svg $D/svg/app-icon-amber.svg --out $D/export/app-icon --png 180,512,1024
node brand/tools/export.mjs $D/svg/favicon.svg --out $D/export/favicon --png 16,32,48,256 --ico
node brand/tools/icons.mjs --symbol $D/svg/symbol-dark.svg --master $D/svg/app-icon.svg --favicon $D/svg/favicon.svg --mono $D/svg/symbol-mono-white.svg --bg "#0A0C10" --out $D/export/icons
