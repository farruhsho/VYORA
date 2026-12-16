#!/usr/bin/env bash
# Renders the three films at 1080x1920. Run from the repository root, in Git Bash, after build.mjs.
set -euo pipefail
D=brand/directions/vertical-cut
node $D/source/motion-build.mjs
for f in logo intro outro; do
  node brand/tools/motion.mjs $D/motion/$f.html --mp4 $D/motion/$f.mp4 --size 1080x1920 --fps 30 --max-mb 1.5
done
