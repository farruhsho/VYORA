#!/usr/bin/env bash
# Rebuilds everything in this variant from geometry.mjs. Run from the repository root in Git Bash.
set -euo pipefail
D=brand/directions/dastovia-blade
node $D/source/build.mjs          # svg/ and the true-pixel strips for the board
node $D/source/construction.mjs   # source/construction-grid, source/dastovia.live
node $D/source/export-png.mjs     # export/
node brand/tools/board.mjs $D/board.json --out $D/board.png
