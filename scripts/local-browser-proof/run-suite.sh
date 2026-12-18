#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${PROOF_RECEIPT:?Expected aggregate receipt path}"
browser=${1:?Expected browser}
lane=${2:-serial}
# WebKit authentication costs more than permissions. Pair it with events
# to keep it off the desktop shared-content critical path.
case "$browser:$lane" in
  webkit:desktop) parts=(shared-desktop permissions) ;;
  webkit:events) parts=(events auth) ;;
  *:serial) parts=(shared permissions remaining) ;;
  *:desktop) parts=(shared-desktop auth) ;;
  *:narrow) parts=(shared-narrow accessibility) ;;
  *:events) parts=(events permissions) ;;
  *) exit 64 ;;
esac
source scripts/local-browser-proof/image-cache.sh
cache=
if (( ${#parts[@]} > 1 )); then
  cache="groupi-suite-$(openssl rand -hex 10)"
fi
receipt=$PROOF_RECEIPT
if [[ -e "$receipt" ]]; then unlink "$receipt"; fi
scratch=$(mktemp -d)
child=
finish() {
  local code=$?
  trap '' TERM INT
  trap - EXIT
  if [[ -n "$child" ]]; then
    kill -TERM "$child" 2>/dev/null || true
    wait "$child" || true
  fi
  local revision=${PROOF_REVISION:-${GITHUB_SHA:-$(git rev-parse HEAD)}}
  if [[ -n "$cache" ]] && ! discard_suite_image "$cache"; then
    # Do not publish even a diagnostic success if shared cleanup is unverified.
    code=1
  elif [[ "$lane" == serial ]]; then
    node scripts/local-browser-proof/merge-suite-receipts.mjs \
      "$scratch" "$receipt" "$browser" "$revision" "$code" || code=1
  else
    node scripts/local-browser-proof/suite-lanes.mjs pack \
      "$scratch" "$lane" "$browser" "$revision" "$code" || code=1
  fi
  for part in "${parts[@]}"; do
    unlink "$scratch/$part.inventory" 2>/dev/null || true
    unlink "$scratch/$part.json" 2>/dev/null || true
  done
  rmdir "$scratch"
  exit "$code"
}
trap finish EXIT
trap 'exit 130' TERM INT

result=0
for part in "${parts[@]}"; do
  PROOF_IMAGE_CACHE="$cache" PROOF_RECEIPT="$scratch/$part.json" PROOF_FULL_INVENTORY="$scratch/$part.inventory" \
    bash scripts/local-browser-proof/run.sh "$browser" normal suite "$part" &
  child=$!
  wait "$child" || result=1
  child=
done
exit "$result"
