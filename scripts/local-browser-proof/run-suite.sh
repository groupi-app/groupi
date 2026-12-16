#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${PROOF_RECEIPT:?Expected aggregate receipt path}"
browser=${1:?Expected browser}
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
  node scripts/local-browser-proof/merge-suite-receipts.mjs \
    "$scratch" "$receipt" "$browser" "${PROOF_REVISION:-${GITHUB_SHA:-$(git rev-parse HEAD)}}" "$code" || code=1
  for part in shared permissions remaining; do
    unlink "$scratch/$part.inventory" 2>/dev/null || true
    unlink "$scratch/$part.json" 2>/dev/null || true
  done
  rmdir "$scratch"
  exit "$code"
}
trap finish EXIT
trap 'exit 130' TERM INT

result=0
for part in shared permissions remaining; do
  PROOF_RECEIPT="$scratch/$part.json" PROOF_FULL_INVENTORY="$scratch/$part.inventory" \
    bash scripts/local-browser-proof/run.sh "$browser" normal suite "$part" &
  child=$!
  wait "$child" || result=1
  child=
done
exit "$result"
