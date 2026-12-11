#!/usr/bin/env bash
# Decides whether the site built in <dir> may replace the one on the gh-pages branch of
# $GITHUB_REPOSITORY: a build of another commit always may; another build of the same commit
# only when its snapshot has totals that cover at least as much of the pool and were taken later.
# Writes publish=true or publish=false to $GITHUB_OUTPUT, and a notice saying why not.
set -euo pipefail
site=$1

# Prints the published file. Returns 2 when there is none, 1 when it could not be read.
published() {
  local error
  error=$(mktemp)
  if gh api -H "Accept: application/vnd.github.raw" "repos/$GITHUB_REPOSITORY/contents/$1?ref=gh-pages" 2> "$error"; then
    rm -f "$error"
    return 0
  fi
  local status=1
  grep -q '(HTTP 404)' "$error" && status=2
  [ "$status" = 2 ] || cat "$error" >&2
  rm -f "$error"
  return "$status"
}
# The pool size and time of a snapshot's totals, or nothing when it has none.
totals() { jq -er '[(.tallies | fromjson | .size // .next | tonumber), (.takenAt | numbers)] | @tsv' 2> /dev/null || true; }
publish() { echo "publish=true" >> "$GITHUB_OUTPUT"; }
skip() {
  echo "publish=false" >> "$GITHUB_OUTPUT"
  echo "::notice::Not publishing: $1"
}

status=0
version=$(published version.json) || status=$?
if [ "$status" = 2 ]; then
  publish
  exit 0
elif [ "$status" != 0 ]; then
  skip "the published version.json could not be read, so this build could not be compared with the site."
  exit 0
fi
if [ "$(jq -r '.commit // empty' <<< "$version" 2> /dev/null || true)" != "$GITHUB_SHA" ]; then
  publish
  exit 0
fi

ours=$(totals 2> /dev/null < "$site/snapshot.json") || ours=
if [ -z "$ours" ]; then
  skip "the site already carries $GITHUB_SHA, and this build of it has no totals."
  exit 0
fi
status=0
snapshot=$(published snapshot.json) || status=$?
if [ "$status" = 1 ]; then
  skip "the published snapshot.json could not be read, so this build's totals could not be compared with it."
  exit 0
fi
theirs=$([ "$status" = 2 ] || totals <<< "$snapshot")
if [ -z "$theirs" ]; then
  publish
  exit 0
fi
read -r our_size our_time <<< "$ours"
read -r their_size their_time <<< "$theirs"
if [ "$(jq -n "$our_size >= $their_size and $our_time > $their_time")" = true ]; then
  publish
else
  skip "the site already carries $GITHUB_SHA with totals over $their_size notes taken at $their_time; this build's cover $our_size notes, taken at $our_time."
fi
