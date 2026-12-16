#!/usr/bin/env bash
# Rebuilds everything in this direction from geometry.mjs. Run from the repository root in Git Bash.
set -euo pipefail
D=brand/directions/dastovia-lens
node $D/source/check.mjs          # distances between letters
node $D/source/build.mjs          # svg/
node $D/source/construction.mjs   # construction-grid, dastovia.live
node $D/source/small-sizes.mjs    # true-pixel tests
node brand/tools/board.mjs $D/board.json --out $D/board.png
