#!/usr/bin/env bash
# The light Moonshine model and the pause detector for OpenHub Voice's end-to-end tests in CI (31 MB),
# checked against their checksums: fetch-test-assets.sh <folder>. What is there already is not fetched again.
set -euo pipefail
assets="$1"
base=https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models
moon=sherpa-onnx-moonshine-tiny-en-quantized-2026-02-27
mkdir -p "$assets/models"
[ -f "$assets/$moon.tar.bz2" ] || curl -fsSL --retry 3 -o "$assets/$moon.tar.bz2" "$base/$moon.tar.bz2"
[ -f "$assets/silero_vad.onnx" ] || curl -fsSL --retry 3 -o "$assets/silero_vad.onnx" "$base/silero_vad.onnx"
# `shasum` is on macOS and on GitHub's Linux machines; `sha256sum` is not on every macOS.
echo "9ec31b342d8fa3240c3b81b8f82e1cf7e3ac467c93ca5a999b741d5887164f8d  $assets/$moon.tar.bz2" | shasum -a 256 -c -
echo "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6  $assets/silero_vad.onnx" | shasum -a 256 -c -
tar -xjf "$assets/$moon.tar.bz2" -C "$assets/models"
cp "$assets/silero_vad.onnx" "$assets/models/"
