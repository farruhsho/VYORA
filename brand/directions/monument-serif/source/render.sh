#!/usr/bin/env bash
# Rebuilds everything in this direction from geometry.mjs. Run from the repository root in Git Bash.
set -euo pipefail
D=brand/directions/monument-serif
node $D/source/build.mjs          # svg/
node $D/source/construction.mjs   # source/construction-grid, source/vyora.live
node $D/source/motion.mjs         # motion/*.html
node $D/source/export-png.mjs     # export/png, export/ico
# vector PDFs: the shared tool also writes a PNG, which is thrown away
mkdir -p $D/export/pdf $D/tmp/pdf
node brand/tools/export.mjs $(ls $D/svg/*.svg | grep -v -e favicon -e symbol-small) --out $D/tmp/pdf --png 64 > /dev/null
mv $D/tmp/pdf/*.pdf $D/export/pdf/
# films: drawn at twice the size and averaged down, which keeps the long arcs smooth
for f in logo intro outro; do
  node brand/tools/motion.mjs $D/motion/$f.html --mp4 $D/tmp/$f-2x.mp4 --size 2160x3840 --fps 30 --crf 8
  ffmpeg -v error -y -i $D/tmp/$f-2x.mp4 -vf "scale=1080:1920:flags=area" -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p \
    -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -movflags +faststart $D/motion/$f.mp4
  node brand/tools/motion.mjs $D/motion/$f.html --webm $D/motion/$f.webm --fps 30
  node brand/tools/motion.mjs $D/motion/$f.html --sheet $D/motion/$f-sheet.png
done
node brand/tools/board.mjs $D/board.json --out $D/board.png
