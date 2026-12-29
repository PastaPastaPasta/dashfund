#!/usr/bin/env bash
# Decides whether the site built in <dir> may replace the one on the gh-pages branch of
# $GITHUB_REPOSITORY: a build of another commit than $GITHUB_SHA always may; another build of the
# same commit only when its snapshot has totals complete over at least as much of the pool, taken
# later. A timed rebuild runs no tests, so it never publishes a commit the site does not carry. Writes publish=true or publish=false to $GITHUB_OUTPUT, and a notice saying why not.
#   publish-check.sh --coverage   prints how far the published totals are complete, or nothing.
# Totals are complete up to the least `through` of their counts, or their `size` when they hold none.
# The branch is read from the checkout $PAGES_CHECKOUT fetched it into, when that is set; otherwise
# with gh, and from raw.githubusercontent.com when gh is missing or cannot read it.
# A build of an ancestor of the published commit never replaces it. Publishing by hand
# ($PAGES_CHECKOUT set) also takes the published commit being an ancestor of this one, unless
# $PUBLISH_UNRELATED is 1; CI, which has no history, relies on its tip-of-main check instead.
# History is read from the repository at $HISTORY_CHECKOUT when that is set, and from this one.
set -euo pipefail

# Prints the published file. Returns 2 when there is none, 1 when it could not be read.
published() {
  local error file status=1
  if [ -n "${PAGES_CHECKOUT:-}" ]; then
    git -C "$PAGES_CHECKOUT" show "FETCH_HEAD:$1" 2> /dev/null || return 2
    return 0
  fi
  error=$(mktemp)
  if command -v gh > /dev/null && file=$(gh api -H "Accept: application/vnd.github.raw" "repos/$GITHUB_REPOSITORY/contents/$1?ref=gh-pages" 2> "$error"); then
    status=0
  elif grep -Fq '(HTTP 404)' "$error"; then
    status=2
  elif file=$(curl -fsSL --max-time 30 "https://raw.githubusercontent.com/$GITHUB_REPOSITORY/gh-pages/$1" 2> "$error"); then
    status=0
  elif grep -Fq 'error: 404' "$error"; then
    status=2
  else
    cat "$error" >&2
  fi
  rm -f "$error"
  [ "$status" != 0 ] || printf '%s\n' "$file"
  return "$status"
}
# How far a snapshot's totals are complete and when they were taken, or nothing when it has none.
totals() { jq -er '[(.tallies | fromjson | [.size, (.campaigns[] | .through)] | map(tonumber) | min), (.takenAt | numbers)] | @tsv' 2> /dev/null || true; }

if [ "${1:-}" = --coverage ]; then
  snapshot=$(published snapshot.json 2> /dev/null) || exit 0
  totals <<< "$snapshot" | cut -f1
  exit 0
fi

site=$1
publish() { echo "publish=true" >> "$GITHUB_OUTPUT"; }
skip() {
  echo "publish=false" >> "$GITHUB_OUTPUT"
  echo "::notice::Not publishing: $1"
}

status=0
version=$(published version.json) || status=$?
if [ "$status" = 2 ] && [ "${GITHUB_EVENT_NAME:-}" != schedule ]; then
  publish
  exit 0
elif [ "$status" = 2 ]; then
  skip "timed rebuilds run no tests, so they do not publish a site that has no version.json."
  exit 0
elif [ "$status" != 0 ]; then
  skip "the published version.json could not be read, so this build could not be compared with the site."
  # No timed rebuild publishes this commit later, so the run must not look like it was published.
  [ "${GITHUB_EVENT_NAME:-}" = schedule ] || exit 1
  exit 0
fi
theirs=$(jq -r '.commit // empty' <<< "$version" 2> /dev/null || true)
if [ "$theirs" != "$GITHUB_SHA" ] && [ "${GITHUB_EVENT_NAME:-}" = schedule ]; then
  skip "timed rebuilds run no tests, so they only refresh a commit that is already published, and the site carries ${theirs:-an unknown commit}."
  exit 0
fi
if [ "$theirs" != "$GITHUB_SHA" ]; then
  # True when either repository shows the first commit to be an ancestor of the second, by the history as it was
  # committed: replacement refs and grafts are left out. This repository is only read, and fetches nothing.
  before() {
    local GIT_NO_REPLACE_OBJECTS=1 GIT_GRAFT_FILE=/dev/null
    export GIT_NO_REPLACE_OBJECTS GIT_GRAFT_FILE
    { [ -n "${HISTORY_CHECKOUT:-}" ] && git -C "$HISTORY_CHECKOUT" merge-base --is-ancestor "$1" "$2" 2> /dev/null; } ||
      GIT_NO_LAZY_FETCH=1 GIT_ALLOW_PROTOCOL='' git merge-base --is-ancestor "$1" "$2" 2> /dev/null
  }
  if [[ ! $theirs =~ ^[0-9a-f]{40}$ ]]; then
    publish
  elif before "$GITHUB_SHA" "$theirs"; then
    skip "the site already carries $theirs, which is later than $GITHUB_SHA."
  elif before "$theirs" "$GITHUB_SHA"; then
    publish
  elif [ -n "${PAGES_CHECKOUT:-}" ] && [ "${PUBLISH_UNRELATED:-}" != 1 ]; then
    skip "the site carries $theirs, and $GITHUB_SHA could not be shown to come after it. Set PUBLISH_UNRELATED=1 to publish over it."
  else
    publish
  fi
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
read -r our_coverage our_time <<< "$ours"
read -r their_coverage their_time <<< "$theirs"
if [ "$(jq -n "$our_coverage >= $their_coverage and $our_time > $their_time")" = true ]; then
  publish
else
  skip "the site already carries $GITHUB_SHA with totals complete over $their_coverage notes, taken at $their_time; this build's are complete over $our_coverage notes, taken at $our_time."
fi
