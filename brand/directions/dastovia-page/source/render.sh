#!/usr/bin/env bash
# Rebuilds everything in this direction from geometry.mjs. Run from the repository root in Git Bash.
set -euo pipefail
D=brand/directions/dastovia-page
node $D/source/build.mjs          # svg/
node $D/source/check.mjs          # geometry, spacing, clean files
node $D/source/construction.mjs   # source/construction-grid, source/dastovia.live
node $D/source/small-sizes.mjs    # source/small-sizes-72px.png, source/board-true-pixels.svg
node brand/tools/board.mjs $D/board.json --out $D/board.png
