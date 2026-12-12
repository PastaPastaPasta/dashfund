#!/usr/bin/env bash
# Builds the site and publishes it to the gh-pages branch of <remote> (default: origin).
# The same thing CI does when main changes; this is for publishing from a checkout. Like CI, it
# leaves the site alone when scripts/publish-check.sh says the build would replace a better one.
set -euo pipefail
cd "$(dirname "$0")/.."
remote=${1:-origin}
url=$(git remote get-url "$remote")
slug=${url#*github.com[:/]}
slug=${slug%.git}
export GITHUB_REPOSITORY=$slug
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The site as it is now, read with the credentials that will publish. The build is compared with
# this revision, and the push is refused if someone published another since.
export PAGES_CHECKOUT="$work/pages"
git init -q "$PAGES_CHECKOUT"
compared=
if git ls-remote --exit-code "$url" refs/heads/gh-pages > /dev/null; then
  git -C "$PAGES_CHECKOUT" fetch -q --depth 1 "$url" gh-pages
  compared=$(git -C "$PAGES_CHECKOUT" rev-parse FETCH_HEAD)
elif [ $? != 2 ]; then
  echo "could not read the gh-pages branch of $url" >&2
  exit 1
fi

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
# A count must reach as far as the published totals do; without them, any count will do.
minimum=$(./scripts/publish-check.sh --coverage) || minimum=
[[ $minimum =~ ^[0-9]+$ ]] || minimum=
(cd web && DASHFUND_BASE="/${slug#*/}/" SNAPSHOT_MINIMUM=$minimum node scripts/snapshot.mjs "http://localhost:$port/${slug#*/}/" "$work/site") || { rm -rf "$work/site/snapshot" "$work/site/snapshot.json"; echo "no snapshot: first visits wait for the network" >&2; }
kill "$preview" 2>/dev/null || true
cp "$work/site/index.html" "$work/site/404.html"
touch "$work/site/.nojekyll"
jq -n --arg commit "$(git rev-parse HEAD)" '{commit: $commit}' > "$work/site/version.json"
revision=$(git rev-parse --short HEAD)
# The source history, to tell whether this build comes after the published one. It is read into a
# repository of its own: this checkout may be shallow or behind, and is left as it is.
export HISTORY_CHECKOUT="$work/history"
git clone -q --bare --filter=blob:none "$url" "$HISTORY_CHECKOUT" 2> /dev/null || git init -q --bare "$HISTORY_CHECKOUT"
git -C "$HISTORY_CHECKOUT" cat-file -e "$(git rev-parse HEAD)^{commit}" 2> /dev/null || git -C "$HISTORY_CHECKOUT" fetch -q "$PWD" HEAD 2> /dev/null || true
GITHUB_SHA=$(git rev-parse HEAD) GITHUB_OUTPUT="$work/check" ./scripts/publish-check.sh "$work/site"
if ! grep -qx 'publish=true' "$work/check"; then
  echo "not publishing $revision" >&2
  exit 0
fi
git -C "$work/site" init -q -b gh-pages
git -C "$work/site" add --all
git -C "$work/site" commit -q -m "deploy: $revision"
git -C "$work/site" push --force-with-lease="gh-pages:$compared" "$url" gh-pages
echo "published $revision to https://${slug%%/*}.github.io/${slug#*/}/"
