#!/usr/bin/env bash
# Turns a PowerPoint deck into the files the portal's slide viewer reads.
# Needs LibreOffice (soffice), poppler (pdftoppm), ImageMagick (convert) and python-pptx.
# Usage: scripts/pptx-to-slides.sh deck.pptx out-folder
# Then upload every file in out-folder from Trainer > Course slides.
set -euo pipefail
deck="$1"; out="$2"; here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; mkdir -p "$out"
cp "$deck" "$tmp/full.pptx"
python3 -I "$here/pptx_slides_manifest.py" "$tmp/full.pptx" "$tmp/base.pptx" "$out/manifest.json"
soffice --headless --convert-to pdf --outdir "$tmp" "$tmp/full.pptx" "$tmp/base.pptx" >/dev/null
pdftoppm -scale-to-x 1600 -scale-to-y 900 -png "$tmp/full.pdf" "$tmp/full"
pdftoppm -scale-to-x 1600 -scale-to-y 900 -png "$tmp/base.pdf" "$tmp/base"
for f in "$tmp"/base-*.png; do k="${f##*-}"; k="${k%.png}"; k="$(printf %02d "$((10#$k))")"
  convert "$f" -quality 82 "$out/slide-$k.webp"
  convert "$tmp/full-${f##*base-}" -quality 82 "$out/slide-$k-full.webp"
done
rm -rf "$tmp"; echo "Wrote $(ls "$out" | wc -l) files to $out"
