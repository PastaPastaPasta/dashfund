#!/usr/bin/env bash
# Builds the site and publishes it to the gh-pages branch of <remote> (default: origin).
# The same thing CI does when main changes; this is for publishing from a checkout.
set -euo pipefail
cd "$(dirname "$0")/.."
remote=${1:-origin}
url=$(git remote get-url "$remote")
slug=${url#*github.com[:/]}
slug=${slug%.git}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

./scripts/build-wasm.sh >/dev/null
(
  cd web
  DASHFUND_BASE="/${slug#*/}/" VITE_SOURCE_URL="https://github.com/$slug" pnpm exec vite build --outDir "$work/site" --emptyOutDir
)
port=4391
(cd web && DASHFUND_BASE="/${slug#*/}/" exec pnpm exec vite preview --outDir "$work/site" --port "$port" --strictPort >/dev/null 2>&1) &
preview=$!
trap 'kill "$preview" 2>/dev/null || true; rm -rf "$work"' EXIT
for _ in $(seq 50); do curl -fs "http://localhost:$port/${slug#*/}/" >/dev/null && break; sleep 0.2; done
# A count must cover the pool the published snapshot covers; without one to read, any count will do.
minimum=$(curl -fsSL "https://raw.githubusercontent.com/$slug/gh-pages/snapshot.json" 2> /dev/null | jq -er '.tallies | fromjson | .size // .next' 2> /dev/null) || minimum=
[[ $minimum =~ ^[0-9]+$ ]] || minimum=
(cd web && DASHFUND_BASE="/${slug#*/}/" SNAPSHOT_MINIMUM=$minimum node scripts/snapshot.mjs "http://localhost:$port/${slug#*/}/" "$work/site") || { rm -rf "$work/site/snapshot" "$work/site/snapshot.json"; echo "no snapshot: first visits wait for the network" >&2; }
kill "$preview" 2>/dev/null || true
cp "$work/site/index.html" "$work/site/404.html"
touch "$work/site/.nojekyll"
jq -n --arg commit "$(git rev-parse HEAD)" '{commit: $commit}' > "$work/site/version.json"
revision=$(git rev-parse --short HEAD)
git -C "$work/site" init -q -b gh-pages
git -C "$work/site" add --all
git -C "$work/site" commit -q -m "deploy: $revision"
git -C "$work/site" push -f "$url" gh-pages
echo "published $revision to https://${slug%%/*}.github.io/${slug#*/}/"
