#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
for tool in ffmpeg ffprobe curl sha256sum python3; do
    command -v "$tool" >/dev/null || { echo "Missing $tool"; exit 1; }
done
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
mkdir -p bin work/model
while read -r hash file; do
    if echo "$hash  $file" | sha256sum -c --status; then continue; fi
    case "$file" in
        bin/deep-filter) url=https://github.com/Rikorose/DeepFilterNet/releases/download/v0.5.6/deep-filter-0.5.6-x86_64-unknown-linux-musl ;;
        work/model/*) url="https://huggingface.co/Systran/faster-whisper-small/resolve/536b0662742c02347bc0e980a01041f333bce120/${file##*/}" ;;
        *) exit 1 ;;
    esac
    curl -fLsS --retry 3 "$url" -o "$file.part"
    echo "$hash  $file.part" | sha256sum -c -
    mv "$file.part" "$file"
done < assets.sha256
chmod +x bin/deep-filter
sha256sum -c assets.sha256
.venv/bin/python -m unittest test_captions
