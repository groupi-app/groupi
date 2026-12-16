#!/usr/bin/env bash
set -euo pipefail
umask 077

browser=${1:-chromium}
scenario=${2:-normal}
mode=${3:-proof}
case "$mode:$browser" in
  proof:chromium|proof:firefox|proof:webkit|suite:chromium|suite:firefox|suite:webkit|suite:mobile-chrome|suite:mobile-safari) ;;
  *) exit 64 ;;
esac
case "$scenario" in normal|application-failure|backend-failure|cancelled) ;; *) exit 64 ;; esac
[[ "$(uname -s)" == Linux ]] && command -v docker >/dev/null || {
  echo 'Local proof requires Linux and Docker' >&2
  exit 69
}
cd "$(git rev-parse --show-toplevel)"
revision=$(git rev-parse HEAD)
expected_revision=${PROOF_REVISION:-${GITHUB_SHA:-$revision}}
[[ "$revision" == "$expected_revision" ]] || exit 65
receipt=${PROOF_RECEIPT:-/tmp/groupi-proof-$browser.json}
rm -f "$receipt"
scratch=$(mktemp -d)
prefix="groupi-proof-$(openssl rand -hex 10)"
backend="$prefix-backend"
web="$prefix-web"
build="$prefix-build"
client="$prefix-client"
stage=preparation-failure
isolated=false capture=false fixture=false discarded=false
started=$SECONDS
startup=0 preparation=0
inventory='{"status":"incomplete","expectedCases":[],"cases":{}}'
diagnostic=${PROOF_DIAGNOSTIC_ONLY:-false}
[[ "$diagnostic" == true || "$diagnostic" == false ]] || exit 64
injected=false

cleanup_suite() {
  runtime -e E2E_FIXTURE_KEY -e GROUPI_TEST_RUN_ID="$prefix" \
    "$build" node packages/web/e2e/isolated-suite/cleanup.mjs >/dev/null 2>&1
}

retire_captures() {
  local page
  while true; do
    page=$(admin run deliveryCapture/mutations:retire "$run_args" 2>/dev/null) || return 1
    if jq -e '.complete == true' <<<"$page" >/dev/null; then return 0; fi
    jq -e '.complete == false and .removed > 0' <<<"$page" >/dev/null || return 1
  done
}

finish() {
  result=$?
  trap '' INT TERM
  trap - EXIT
  if [[ "$mode" == suite ]]; then
    docker rm -fv "$client" >/dev/null 2>&1 || true
    inventory=$(node scripts/local-browser-proof/suite-report.mjs "$scratch/expected" "$scratch/actual")
    if [[ "$isolated" == true && -n ${run_args:-} ]]; then
      if cleanup_suite; then fixture=true; fi
      if ! retire_captures; then capture=false; fi
    fi
  fi
  for name in "$client" "$web" "$backend"; do
    docker rm -fv "$name" >/dev/null 2>&1 || true
  done
  docker image rm "$build" >/dev/null 2>&1 || true
  rm -rf "$scratch"
  if remaining=$(docker ps -aq --filter "label=groupi.proof=$prefix") &&
    [[ -z "$remaining" && ! -e "$scratch" ]] &&
    images=$(docker image ls -q "$build") && [[ -z "$images" ]]; then
    discarded=true
  fi
  jq -n --arg revision "$revision" --arg browser "$browser" --arg scenario "$scenario" \
    --arg status "$stage" --arg mode "$mode" --arg attempt "$prefix" \
    --argjson inventory "$inventory" --argjson diagnosticOnly "$diagnostic" \
    --argjson preparationSeconds "$preparation" --argjson elapsedSeconds "$((SECONDS - started))" \
    --argjson injected "$injected" --argjson startupSeconds "$startup" --argjson isolated "$isolated" \
    --argjson captureVerified "$capture" --argjson fixtureRetired "$fixture" \
    --argjson discarded "$discarded" --argjson diskAvailableKiB "$(df -Pk . | awk 'NR==2{print $4}')" \
    '{ $revision, $browser, $scenario, $status, $elapsedSeconds, $startupSeconds,
       $mode, $attempt, $diagnosticOnly, $inventory, $preparationSeconds,
       $isolated, $injected, $captureVerified, $fixtureRetired, $discarded, $diskAvailableKiB,
       releaseEligible: false }' > "$receipt"
  jq 'del(.inventory)' "$receipt"
  if [[ $result == 0 ]]; then
    node --input-type=module -e '
      import { readFileSync } from "node:fs";
      import { complete } from "./scripts/local-browser-proof/receipt.mjs";
      process.exitCode = complete(JSON.parse(readFileSync(process.argv[1]))) ? 0 : 1;
    ' "$receipt"
  else
    exit "$result"
  fi
}
trap finish EXIT
trap 'stage=cancelled; exit 130' INT TERM

# Only the immutable Git tree enters the build context.
git archive "$revision" | tar -x -C "$scratch"
docker build -f "$scratch/scripts/local-browser-proof/Dockerfile" -t "$build" "$scratch" >/dev/null 2>&1
backend_image=ghcr.io/convex/convex-backend@sha256:3f80ac31cae019a7bf7cd638bf4c2b046e3f0f1038fe673c1e7679c1a43577f7
docker pull "$backend_image" >/dev/null
boot_started=$SECONDS
preparation=$((boot_started - started))

stage=backend-failure
docker run -d --name "$backend" --label "groupi.proof=$prefix" \
  --network none --cap-drop ALL --security-opt no-new-privileges \
  --tmpfs /convex/data:rw,nosuid,nodev --log-driver none \
  -e INSTANCE_NAME="$prefix" -e DISABLE_BEACON=1 -e DO_NOT_REQUIRE_SSL=1 \
  -e CONVEX_CLOUD_ORIGIN=http://localhost:3210 -e CONVEX_SITE_ORIGIN=http://localhost:3211 \
  "$backend_image" >/dev/null

sandbox=(--network "container:$backend" --cap-drop ALL --security-opt no-new-privileges --label "groupi.proof=$prefix" --log-driver none)
runtime() {
  timeout --kill-after=3s 30s docker run --rm "${sandbox[@]}" --name "$client" "$@"
}
ready() {
  runtime "$build" node -e '
    fetch(process.argv[1], { redirect: "error", signal: AbortSignal.timeout(2500) })
      .then(r => { if (!r.ok) process.exitCode = 1; })
      .catch(() => { process.exitCode = 1; });
  ' "$1" >/dev/null 2>&1
}
wait_ready() {
  until ready "$1"; do
    ((SECONDS - boot_started < 600)) || return 1
    sleep 2
  done
}

[[ "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$backend")" == none ]]
runtime "$build" node scripts/local-browser-proof/egress.mjs >/dev/null 2>&1
isolated=true
wait_ready http://localhost:3210/version

export CONVEX_SELF_HOSTED_ADMIN_KEY
CONVEX_SELF_HOSTED_ADMIN_KEY=$(docker exec "$backend" ./generate_admin_key.sh)
export BETTER_AUTH_SECRET E2E_FIXTURE_KEY
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
E2E_FIXTURE_KEY=$(openssl rand -hex 32)
run_args=$(jq -cn --arg runId "$prefix" '{ $runId }')
expires=$(( ($(date +%s) + 3600) * 1000 ))
admin() {
  runtime -e CONVEX_SELF_HOSTED_ADMIN_KEY -e CONVEX_SELF_HOSTED_URL=http://localhost:3210 \
    "$build" pnpm exec convex "$@"
}
provision() {
  local remaining=$((600 - (SECONDS - boot_started)))
  ((remaining > 0)) || return 1
  timeout "$remaining" docker run --rm "${sandbox[@]}" --name "$client" -i \
    -e CONVEX_SELF_HOSTED_ADMIN_KEY -e CONVEX_SELF_HOSTED_URL=http://localhost:3210 \
    "$build" bash -ec 'pnpm exec convex env set --force --from-file /dev/stdin &&
       pnpm exec convex deploy --typecheck disable --codegen disable --yes' >/dev/null 2>&1 <<ENV
SITE_URL=http://localhost:3000
BETTER_AUTH_SECRET=$BETTER_AUTH_SECRET
E2E_TESTING=true
E2E_FIXTURE_KEY=$E2E_FIXTURE_KEY
GROUPI_TEST_RUN_ID=$prefix
GROUPI_TEST_RUN_EXPIRES_AT=$expires
GROUPI_TEST_DELIVERY_MODE=capture
ENV
}
provision
wait_ready http://localhost:3211/api/v2/health
admin run deliveryCapture/queries:proof "$run_args" 2>/dev/null |
  jq -e --arg run "$prefix" '.runId == $run and (.channels | sort) == ["discord","email","push","webhook"]' >/dev/null
if [[ "$mode" == suite ]]; then capture=true; fi

stage=application-failure
runtime_env=(-e E2E_TESTING=true -e E2E_BASE_URL=http://localhost:3000 -e E2E_FIXTURE_KEY \
  -e BETTER_AUTH_SECRET -e BETTER_AUTH_URL=http://localhost:3000 -e GROUPI_TEST_RUN_ID="$prefix")
docker run -d --name "$web" "${sandbox[@]}" "${runtime_env[@]}" "$build" \
  pnpm --dir packages/web exec next start --hostname 127.0.0.1 >/dev/null
wait_ready http://localhost:3000
wait_ready http://localhost:3000/api/auth/get-session
startup=$((SECONDS - boot_started))
(( startup <= 600 ))

case "$scenario" in
  backend-failure) docker stop -t 2 "$backend" >/dev/null; injected=true ;;
  cancelled) injected=true; kill -TERM "$$" ;;
esac

if [[ "$mode" == suite ]]; then
  suite_playwright() {
    docker run --rm "${sandbox[@]}" --name "$client" "${runtime_env[@]}" -e CI=true \
      --shm-size 1g "$build" pnpm --dir packages/web exec playwright test \
      --config e2e/isolated-suite/playwright.config.ts --project "$browser" "$@"
  }
  suite_playwright --list >"$scratch/expected" 2>/dev/null
  suite_code=0
  suite_playwright >"$scratch/actual" 2>/dev/null || suite_code=$?
  inventory=$(node scripts/local-browser-proof/suite-report.mjs "$scratch/expected" "$scratch/actual")
  stage=$(jq -r .status <<<"$inventory")
  if (( suite_code != 0 )) && [[ "$stage" == passed ]]; then stage=application-failure; fi
  [[ "$stage" == passed ]]
  exit
fi

proof_code=0
proof_output=$(docker run --rm "${sandbox[@]}" --name "$client" "${runtime_env[@]}" -e CI=true -e GROUPI_LOCAL_PROOF="$scenario" \
  --shm-size 1g "$build" pnpm --dir packages/web exec playwright test \
  --config e2e/local-proof/playwright.config.ts --project "$browser" 2>/dev/null |
  awk '$0 == "GROUPI_PROOF_FIXTURE_RETIRED" || $0 == "GROUPI_PROOF_INJECTED"') || proof_code=$?
if [[ "$proof_output" == *GROUPI_PROOF_INJECTED* && "$scenario" == application-failure ]]; then
  injected=true
fi
if [[ "$proof_output" == *GROUPI_PROOF_FIXTURE_RETIRED* ]]; then
  if fixture_id=$(admin run e2e/mutations:listFixtureRunAttempts "$run_args" 2>/dev/null |
    jq -er 'select((.attempts | length) == 1) | .attempts[0]._id'); then
    retire_args=$(jq -c --arg fixtureId "$fixture_id" '. + {$fixtureId}' <<< "$run_args")
    if admin run e2e/mutations:retireFixtureRunAttempt "$retire_args" 2>/dev/null |
      jq -e --arg run "$prefix" '.success == true and .runId == $run and (.retiredAt | type) == "number"' >/dev/null; then
      fixture=true
    fi
  fi
fi
if (( proof_code != 0 )); then
  if ! ready http://localhost:3210/version || ! ready http://localhost:3211/api/v2/health; then
    stage=backend-failure
  fi
  exit 1
fi

stage=capture-failure
list_args=$(jq -c '. + {paginationOpts:{cursor:null,numItems:20}}' <<< "$run_args")
admin run deliveryCapture/queries:list "$list_args" 2>/dev/null |
  jq -e --arg run "$prefix" '.isDone and any(.page[]; .runId == $run and .channel == "email" and .recipient == "local-proof@test.groupi.gg")' >/dev/null
capture=true
admin run deliveryCapture/mutations:retire "$run_args" 2>/dev/null |
  jq -e '.complete == true' >/dev/null
stage=passed
