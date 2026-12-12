#!/usr/bin/env bash
# Blender 4.3 with Cycles, ImageMagick 6 with WebP support.
set -euo pipefail
cd "$(dirname "$0")/.."
SLIME_RENDER_DIR="$(mktemp -d)"
export SLIME_RENDER_DIR
trap 'rm -f -- "$SLIME_RENDER_DIR"/{cat,dog,dino}.png && rmdir "$SLIME_RENDER_DIR"' EXIT
mkdir -p public/characters
blender -b --factory-startup --python-exit-code 1 -P art/mascots.py
for name in dog dino cat; do
    convert "$SLIME_RENDER_DIR/$name.png" -trim +repage -quality 95 "public/characters/$name.webp"
done
