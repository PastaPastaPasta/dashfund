#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build -p dashfund-view --release --target wasm32-unknown-unknown
out=web/src/wasm
rm -rf "$out"
wasm-bindgen --target web --out-dir "$out" --out-name dashfund_view \
  target/wasm32-unknown-unknown/release/dashfund_view.wasm
if command -v wasm-opt >/dev/null; then
  wasm-opt -Os "$out/dashfund_view_bg.wasm" -o "$out/dashfund_view_bg.wasm"
fi
ls -l "$out"
