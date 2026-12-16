#!/usr/bin/env bash
set -euo pipefail
umask 077

browser=$1
scenario=$2
count=$3
budget=$4
case "$browser" in chromium|firefox|webkit) ;; *) exit 64 ;; esac
case "$scenario" in normal|application-failure|backend-failure|cancelled) ;; *) exit 64 ;; esac
case "$count:$scenario:$browser:$budget" in 1:*:*:12m|1:*:*:40m|5:normal:chromium:12m) ;; *) exit 64 ;; esac

: "${GITHUB_SHA:?Expected GitHub candidate revision}"
: "${PROOF_RECEIPT_DIR:?Expected proof receipt directory}"
mkdir -p "$PROOF_RECEIPT_DIR"
for ((round = 1; round <= count; round++)); do
  export PROOF_RECEIPT="$PROOF_RECEIPT_DIR/proof-$round.json"
  test ! -e "$PROOF_RECEIPT"
  result=0
  timeout --signal=TERM --kill-after=30s "$budget" \
    bash scripts/local-browser-proof/run.sh "$browser" "$scenario" || result=$?

  jq -e --arg revision "$GITHUB_SHA" --arg browser "$browser" --arg scenario "$scenario" \
    --argjson code "$result" '
      .revision == $revision and .browser == $browser and .scenario == $scenario and
      .isolated == true and .discarded == true and .releaseEligible == false and
      (if $scenario == "normal" then
        $code == 0 and .status == "passed" and
        .captureVerified == true and .fixtureRetired == true
      else
        $code != 0 and .injected == true and .status == $scenario and
        (if $scenario == "backend-failure" then true else .fixtureRetired == true end)
      end)
    ' "$PROOF_RECEIPT" >/dev/null
done
