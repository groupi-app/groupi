#!/usr/bin/env bash
set -euo pipefail
umask 077

browser=${1:-chromium}
scenario=${2:-normal}
mode=${3:-proof}
partition=${4:-all}
case "$mode:$partition" in
  *:all) suite_filter=() ;;
  suite:shared) suite_filter=('content/shared-content\.spec\.ts$') ;;
  suite:permissions) suite_filter=('permissions/event-group\.spec\.ts$') ;;
  suite:accessibility) suite_filter=('[/\\]accessibility[/\\]') ;;
  suite:auth) suite_filter=('[/\\]auth[/\\]') ;;
  suite:events) suite_filter=('^(?!.*(?:[/\\](?:accessibility|auth)[/\\]|(?:content/shared-content|permissions/event-group)\.spec\.ts$)).*') ;;
  suite:remaining) suite_filter=('^(?!.*(?:content/shared-content|permissions/event-group)\.spec\.ts$).*') ;;
  *) exit 64 ;;
esac
case "$mode:$browser" in
  proof:chromium|proof:firefox|proof:webkit) ;;
  suite:*|visual:*)
    case "$browser" in chromium|firefox|webkit|mobile-chrome|mobile-safari) ;; *) exit 64 ;; esac
    ;;
  *) exit 64 ;;
esac
case "$scenario" in normal|application-failure|backend-failure|cancelled) ;; *) exit 64 ;; esac
[[ "$mode" == proof || "$scenario" == normal ]] || exit 64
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
network="$prefix-network"
browser_client="$prefix-browser"
build="$prefix-build"
client="$prefix-client"
stage=preparation-failure
pull_pid=
phase=archive
isolated=false capture=false fixture=false discarded=false
started=$SECONDS
startup=0 preparation=0
inventory='{"status":"incomplete","expectedCases":[],"cases":{}}'
diagnostic=${PROOF_DIAGNOSTIC_ONLY:-false}
[[ "$diagnostic" == true || "$diagnostic" == false ]] || exit 64
if [[ "$mode" == visual || ${GROUPI_HYDRATION_DIAGNOSTIC:-0} == 1 ]]; then
  diagnostic=true
fi
injected=false
suite_code=null

finish() {
  result=$?
  trap '' INT TERM
  trap - EXIT
  if [[ -n ${pull_pid:-} ]]; then
    kill "$pull_pid" 2>/dev/null || true
    wait "$pull_pid" 2>/dev/null || true
  fi
  if [[ "$mode" != proof ]]; then
    for name in "$browser_client" "$client" "$prefix-admin" "$web"; do
      docker rm -fv "$name" >/dev/null 2>&1 || true
    done
    inventory=$(node scripts/local-browser-proof/suite-report.mjs "$scratch/expected" "$scratch/actual" 3>&-)
    if [[ "$isolated" == true && -n ${run_args:-} ]]; then
      if admin cleanup-fixtures "$prefix" >/dev/null 2>&1; then fixture=true; fi
      if ! admin cleanup-delivery "$prefix" >/dev/null 2>&1; then capture=false; fi
    fi
  fi
  local backend_exit
  if [[ "$(docker inspect --format '{{.State.OOMKilled}}' "$backend" 2>/dev/null)" == true ]]; then
    echo 'Local Convex backend was OOM-killed'
  fi
  backend_exit=$(docker inspect --format '{{.State.ExitCode}}' "$backend" 2>/dev/null) || backend_exit=null
  [[ "$backend_exit" =~ ^[0-9]+$ ]] || backend_exit=null
  for name in "$browser_client" "$client" "$prefix-bundle" "$prefix-admin" "$web" "$backend" "$network"; do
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
    --arg status "$stage" --arg phase "$phase" --argjson exitCode "$result" --argjson backendExitCode "$backend_exit" --argjson suiteExitCode "$suite_code" --arg mode "$mode" --arg attempt "$prefix" \
    --argjson inventory "$inventory" --argjson diagnosticOnly "$diagnostic" \
    --argjson preparationSeconds "$preparation" --argjson elapsedSeconds "$((SECONDS - started))" \
    --argjson injected "$injected" --argjson startupSeconds "$startup" --argjson isolated "$isolated" \
    --argjson captureVerified "$capture" --argjson fixtureRetired "$fixture" \
    --argjson discarded "$discarded" --argjson diskAvailableKiB "$(df -Pk . | awk 'NR==2{print $4}')" \
    '{ $revision, $browser, $scenario, $status, $phase, $exitCode, $backendExitCode, $suiteExitCode, $elapsedSeconds, $startupSeconds,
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

backend_image=ghcr.io/convex/convex-backend@sha256:3f80ac31cae019a7bf7cd638bf4c2b046e3f0f1038fe673c1e7679c1a43577f7
supervisor_image=mcr.microsoft.com/playwright:v1.58.0-noble@sha256:35c7d48b4ccaf3aca5018f5f1bf7f50c7da7d61d176c530741f4f2e9ca336c34
source scripts/local-browser-proof/image-cache.sh
prepare_proof_image "$revision" "$scratch" "$build" "$mode" "$backend_image" "$supervisor_image"
admin_script=$(<scripts/local-browser-proof/admin.mjs)
boot_started=$SECONDS
preparation=$((boot_started - started))

stage=isolation-failure
phase=namespace
docker run -d --name "$network" --label "groupi.proof=$prefix" \
  --network none --cap-drop ALL --security-opt no-new-privileges --log-driver none \
  "$supervisor_image" sleep infinity >/dev/null
sandbox=(--network "container:$network" --cap-drop ALL --security-opt no-new-privileges --label "groupi.proof=$prefix" --log-driver none)
[[ "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$network")" == none ]]
phase=egress
timeout 20 docker run --rm "${sandbox[@]}" --name "$client" \
  "$supervisor_image" node --input-type=module -e "$(<scripts/local-browser-proof/egress.mjs)" >/dev/null 2>&1
isolated=true

stage=backend-failure
phase=backend-start
backend_cpu=()
browser_cpu=()
browser_rendering=()
if [[ "$mode" == suite && ( "$browser" == webkit || "$browser" == mobile-safari ) ]]; then
  if [[ ${GITHUB_ACTIONS:-} == true ]]; then
    # Mesa's software renderer otherwise sizes its thread pool from the CPUs
    # it sees, which can compete with the isolated Next and Convex processes.
    browser_rendering=(-e LP_NUM_THREADS=1)
  fi
  affinity_script=$(<scripts/local-browser-proof/cpu-affinity.mjs)
  # Probe inside Docker because its Linux CPU IDs may differ from the client's.
  cpu_sets=$(timeout 10 docker exec "$network" node --input-type=module -e "$affinity_script"'
    const sets = currentBrowserSuiteCpuSets();
    if (sets) process.stdout.write([sets.layout, sets.backend, sets.browser].join(" "));
  ' 2>/dev/null) || cpu_sets=
  read -r cpu_layout backend_set browser_set <<< "$cpu_sets"

  verify_cpu_set() {
    timeout 10 docker run --rm "${sandbox[@]}" --name "$client" --cpuset-cpus "$1" \
      "$supervisor_image" node --input-type=module -e "$affinity_script"'
        process.exitCode = checkCpuSet(process.argv[1]) ? 0 : 1;
      ' "$1" >/dev/null 2>&1
  }

  if [[ "$cpu_layout" =~ ^(HYBRID|DISTINCT)$ && -n "$backend_set" && -n "$browser_set" ]] &&
    verify_cpu_set "$backend_set" && verify_cpu_set "$browser_set"; then
    backend_cpu=(--cpuset-cpus "$backend_set")
    browser_cpu=(--cpuset-cpus "$browser_set")
  else
    docker rm -fv "$client" >/dev/null 2>&1 || true
    cpu_layout=SHARED
  fi
  if { : >&3; } 2>/dev/null; then
    printf 'GROUPI_PROOF_CPU_LAYOUT_%s\n' "$cpu_layout" >&3
  else
    printf 'GROUPI_PROOF_CPU_LAYOUT_%s\n' "$cpu_layout"
  fi
fi

# Favor Convex on the shared runner and limit active isolate threads to avoid
# oversubscribing CPU during concurrent query invalidation.
docker run -d --name "$backend" "${sandbox[@]}" "${backend_cpu[@]}" --cpu-shares 8192 \
  --tmpfs /convex/data:rw,nosuid,nodev \
  -e INSTANCE_NAME="$prefix" -e DISABLE_BEACON=1 -e DO_NOT_REQUIRE_SSL=1 -e FUNRUN_ISOLATE_ACTIVE_THREADS=2 \
  -e CONVEX_CLOUD_ORIGIN=http://localhost:3210 -e CONVEX_SITE_ORIGIN=http://localhost:3211 \
  "$backend_image" >/dev/null

runtime() {
  timeout --kill-after=3s 30s docker run --rm "${sandbox[@]}" --name "$client" "$@"
}
ready() {
  runtime "$supervisor_image" node -e '
    fetch(process.argv[1], { redirect: "error", signal: AbortSignal.timeout(2500) })
      .then(r => { if (!r.ok) process.exitCode = 1; })
      .catch(() => { process.exitCode = 1; });
  ' "$1" >/dev/null 2>&1
}
wait_ready() {
  until ready "$1"; do
    if [[ -n ${2:-} ]]; then
      [[ "$(docker inspect -f '{{.State.Running}}' "$2" 2>/dev/null)" == true ]] || return 1
    fi
    ((SECONDS - boot_started < 600)) || return 1
    sleep 2
  done
}

phase=backend-readiness
wait_ready http://127.0.0.1:3210/version "$backend"

phase=admin-key
export CONVEX_SELF_HOSTED_ADMIN_KEY
CONVEX_SELF_HOSTED_ADMIN_KEY=$(docker exec "$backend" ./generate_admin_key.sh 2>/dev/null)
export BETTER_AUTH_SECRET E2E_FIXTURE_KEY
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
E2E_FIXTURE_KEY=$(openssl rand -hex 32)
run_args=$(jq -cn --arg runId "$prefix" '{ $runId }')
expires=$(( ($(date +%s) + 3600) * 1000 ))
admin() {
  local limit=30
  if [[ "$1" == push ]]; then limit=$((600 - (SECONDS - boot_started))); fi
  ((limit > 0)) || return 1
  timeout "$limit" docker run --rm -i "${sandbox[@]}" --name "$prefix-admin" \
    -e CONVEX_SELF_HOSTED_ADMIN_KEY -e BETTER_AUTH_SECRET -e E2E_FIXTURE_KEY \
    "$supervisor_image" node --input-type=module -e "$admin_script" -- "$@"
}
# Candidate tooling produces data with a placeholder. The supervisor reads it
# as JSON and substitutes the real key only inside the pinned tool container.
phase=backend-bundle
if timeout 300 docker run --rm "${sandbox[@]}" --name "$prefix-bundle" "$build" bash -ec '
  export CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210
  export CONVEX_SELF_HOSTED_ADMIN_KEY=groupi-bundle-placeholder
  node node_modules/convex/bin/main.js deploy --typecheck disable --codegen disable --yes \
    --skip-workos-check --push-all-modules --write-push-request /tmp/proof-push >/dev/null
  cat /tmp/proof-push.json
' > "$scratch/push.json" 2>"$scratch/bundle-error"; then
  :
else
  bundle_code=$?
  if grep -qi 'permission denied\|EACCES' "$scratch/bundle-error"; then
    phase=backend-bundle-permission
  elif grep -q 'Could not resolve\|MODULE_NOT_FOUND' "$scratch/bundle-error"; then
    phase=backend-bundle-module-resolution
  elif grep -qi 'network\|ECONNREFUSED' "$scratch/bundle-error"; then
    phase=backend-bundle-network
  fi
  exit "$bundle_code"
fi
phase=backend-environment
admin environment "$prefix" "$expires" >/dev/null
phase=backend-push
admin push < "$scratch/push.json" >/dev/null
phase=http-readiness
wait_ready http://localhost:3211/api/v2/health "$backend"
phase=capture-readiness
admin run deliveryCapture/queries:proof "$run_args" 2>/dev/null |
  jq -e --arg run "$prefix" '.runId == $run and (.channels | sort) == ["discord","email","push","webhook"]' >/dev/null
if [[ "$mode" != proof ]]; then capture=true; fi

stage=application-failure
phase=web-start
runtime_env=(-e E2E_TESTING=true -e E2E_BASE_URL=http://localhost:3000 -e E2E_FIXTURE_KEY \
  -e BETTER_AUTH_SECRET -e BETTER_AUTH_URL=http://localhost:3000 -e GROUPI_TEST_RUN_ID="$prefix")
docker run -d --name "$web" "${sandbox[@]}" "${browser_cpu[@]}" "${runtime_env[@]}" -w /source/packages/web "$build" \
  node node_modules/next/dist/bin/next start --hostname 127.0.0.1 >/dev/null
phase=web-readiness
wait_ready http://localhost:3000 "$web"
wait_ready http://localhost:3000/api/auth/get-session "$web"
startup=$((SECONDS - boot_started))
(( startup <= 600 ))

classify_backend_logs() {
  local classifier labels
  classifier=$(<scripts/local-browser-proof/backend-log-diagnostic.mjs)
  # Only the pinned supervisor receives the admin key and raw in-memory response.
  if ! labels=$(timeout -k 1s 12s docker run --rm "${sandbox[@]}" --name "$client" \
    -e CONVEX_SELF_HOSTED_ADMIN_KEY "$supervisor_image" node --input-type=module \
    -e "$classifier"'
      try {
        const fetchSince = cursor => fetch(
          "http://127.0.0.1:3210/api/stream_function_logs?cursor=" + cursor,
          {
            headers: { Authorization: "Convex " + process.env.CONVEX_SELF_HOSTED_ADMIN_KEY },
            redirect: "error",
            signal: AbortSignal.timeout(4500)
          }
        );
        const labels = await classifyRecentBackendLogs({
          browserStartedMs: Number(process.argv[1]),
          nowMs: Date.now(),
          fetchSince,
        });
        for (const label of labels)
          process.stdout.write(label + "\n");
      } catch {
        process.exitCode = 1;
      }
    ' "$browser_started_ms" 2>/dev/null); then
    echo 'GROUPI_PROOF_BACKEND_LOG_UNAVAILABLE'
    return
  fi
  if [[ -z "$labels" ]]; then
    echo 'GROUPI_PROOF_BACKEND_LOG_NO_MATCH'
    return
  fi
  printf '%s\n' "$labels" |
    grep -E '^GROUPI_PROOF_BACKEND_QUERY_(EVENT_HEADER|EVENT_ATTENDEES|EVENT_AVAILABILITY|EVENT_POST_FEED|ADDON_COMPLETION|EVENT_ADDONS|CONTENT_FEED_LIST|CONTENT_FEED_PINNED|GROUP_POLL)_(AUTH_REQUIRED|ACCESS_DENIED|READ_LIMIT|OVERLOADED|RATE_LIMIT|TIMEOUT|RESOURCE_LIMIT|CONCURRENCY|MISSING_COMPONENT|OTHER)$' || true
}

browser_started_ms=$(( $(date +%s) * 1000 ))
if [[ "$mode" != proof ]]; then
  phase=browser
  config=e2e/isolated-suite/playwright.config.ts
  if [[ "$mode" == visual ]]; then config=e2e/visual/playwright.config.ts; fi
  suite_playwright() {
    docker run --rm "${sandbox[@]}" --name "$browser_client" "${browser_cpu[@]}" "${runtime_env[@]}" -e CI=true -e GROUPI_HYDRATION_DIAGNOSTIC \
      "${browser_rendering[@]}" --shm-size 1g -w /source/packages/web "$build" node node_modules/@playwright/test/cli.js test \
      --config "$config" --project="$browser" "$@"
  }
  if [[ "$partition" != all ]]; then
    suite_playwright --list >"${PROOF_FULL_INVENTORY:?}" 2>/dev/null 3>&-
  fi
  suite_playwright --list -- "${suite_filter[@]}" >"$scratch/expected" 2>/dev/null 3>&-
  suite_playwright -- "${suite_filter[@]}" >"$scratch/actual" 2>/dev/null 3>&- &
  wait "$!" && suite_code=0 || suite_code=$?
  inventory=$(node scripts/local-browser-proof/suite-report.mjs "$scratch/expected" "$scratch/actual" 3>&-)
  stage=$(jq -r .status <<<"$inventory")
  if (( suite_code != 0 )) && [[ "$stage" == passed ]]; then stage=application-failure; fi
  if [[ "$mode" == suite && "$stage" != passed ]]; then
    # Hosted suite stdout is suppressed. Send only sanitized diagnostics to FD 3.
    if { : >&3; } 2>/dev/null; then
      classify_backend_logs >&3
    else
      classify_backend_logs
    fi
  fi
  [[ "$stage" == passed ]]
  exit
fi

retire_fixtures() {
  local cursor=null page page_args fixture_id retire_args page_number total=0
  for ((page_number=0; page_number<50; page_number++)); do
    page_args=$(jq -c --argjson cursor "$cursor" '. + {$cursor}' <<< "$run_args") || return
    page=$(admin run e2e/mutations:listFixtureRunAttempts "$page_args" 2>/dev/null) || return
    jq -e '(.nextCursor == null or (.nextCursor | type) == "string") and
      (.attempts | type == "array" and all(._id | type == "string"))' <<< "$page" >/dev/null || return
    while IFS= read -r fixture_id; do
      retire_args=$(jq -c --arg fixtureId "$fixture_id" '. + {$fixtureId}' <<< "$run_args") || return
      admin run e2e/mutations:retireFixtureRunAttempt "$retire_args" 2>/dev/null |
        jq -e --arg run "$prefix" '.success == true and .runId == $run and (.retiredAt | type) == "number"' >/dev/null || return
      total=$((total + 1))
    done < <(jq -r '.attempts[]._id' <<< "$page")
    cursor=$(jq -c '.nextCursor' <<< "$page") || return
    if [[ "$cursor" == null ]]; then
      ((total > 0))
      return
    fi
  done
  return 1
}

run_browser() {
  docker run --rm "${sandbox[@]}" --name "$browser_client" "${runtime_env[@]}" \
    -e CI=true -e GROUPI_LOCAL_PROOF="$scenario" --shm-size 1g -w /source/packages/web "$build" \
    node node_modules/@playwright/test/cli.js test \
    --config e2e/local-proof/playwright.config.ts --project "$browser" 2>/dev/null |
    awk '/^GROUPI_PROOF_(FIXTURE_RETIRED|INJECTED|READY_FOR_DRILL|OBSERVED_BACKEND_OUTAGE|STEP_AUTH|STEP_ONBOARDING|ONBOARDING_VIEW_(SIGN_IN|ONBOARDING_FORM|ONBOARDING_GUARD|OTHER_ROUTE)|STEP_CREATE|STEP_CREATE_DATE|STEP_CREATE_PERMISSIONS|STEP_CREATE_ADDONS|STEP_SYNC|STEP_SYNC_LOGIN|STEP_SYNC_SESSION|STEP_SYNC_VIEW|STEP_SYNC_EDIT|STEP_SYNC_SAVE|STEP_SYNC_LIVE|STEP_SYNC_RELOAD|STEP_INVITE|STEP_INVITE_SENT|SOCKET_UPDATED|SOCKET_AUTH_ERROR|SOCKET_INITIAL_ONLY|SOCKET_NO_HEADER_VALUE|SOCKET_NO_HEADER_SUBSCRIPTION|SOCKET_NO_SOCKET|SOCKET_AGE_(UNAVAILABLE|WITHIN_250MS|WITHIN_2S|OVER_2S)|MULTIPLE_HEADER_SOCKETS|OBSERVER_ERROR_(NONE|REACT_DEPTH|TRANSITION|MISSING_CONTEXT|CONVEX_EXCEPTION|INVALID_TIME|SCRIPT_LOAD|REACT_HOOKS|OTHER)|OBSERVER_(SOCKET_AUTH_ERROR|(SESSION|TOKEN)_(HTTP_(UNSEEN|OK|HTTP_4XX|HTTP_5XX|OTHER|NETWORK)|FAILURE_(UNSEEN|HTTP_4XX|HTTP_5XX|OTHER|NETWORK)))|OBSERVER_QUERY_FAILURE_(EVENT_HEADER|EVENT_ATTENDEES|EVENT_AVAILABILITY|EVENT_POST_FEED|ADDON_COMPLETION|EVENT_ADDONS|CURRENT_USER|OTHER_QUERY)_(AUTH_REQUIRED|ACCESS_DENIED|EVENT_NOT_FOUND|ARGUMENT_VALIDATION|READ_LIMIT|OTHER)|OBSERVER_SOURCE_(EVENT_HEADER|EVENT_MEMBERS|EVENT_POSTS|EVENT_DATA|EVENT_ROUTE|EVENT_SETTINGS|ADDON_RUNTIME|GROUP_HISTORY|AUTH_LAYOUT|CONVEX_PROVIDER|VISIBILITY_PROVIDER|GLOBAL_USER|REACT|CONVEX_CLIENT|BETTER_AUTH|MOTION|UNRESOLVED)|OBSERVER_VIEW_(EVENT_ERROR|EVENT_LOADING|EVENT_REDIRECT|EVENT_ROUTE|EVENT_LIST|EVENT_SUBPAGE|SIGN_IN|ONBOARDING|OTHER_ROUTE|UNAVAILABLE)|OBSERVER_TITLE_(ABSENT|MULTIPLE|ORIGINAL|UPDATED|OTHER|UNAVAILABLE)|FAILURE_EDIT_NOT_PERSISTED|FAILURE_EDIT_NOT_LIVE|FAILURE_SETTINGS_DENIED|FAILURE_STRICT_LOCATOR|FAILURE_NAVIGATION|FAILURE_HTTP_STATUS|FAILURE_TIMEOUT|FAILURE_UI_ASSERTION|FAILURE_SESSION_SETUP|FAILURE_UNKNOWN)$/ {print; fflush()}'
}

phase=browser
proof_log="$scratch/proof-markers"
run_browser > "$proof_log" &
proof_pid=$!
if [[ "$scenario" == backend-failure || "$scenario" == cancelled ]]; then
  drill_started=$SECONDS
  until grep -qx GROUPI_PROOF_READY_FOR_DRILL "$proof_log"; do
    kill -0 "$proof_pid" 2>/dev/null && (( SECONDS - drill_started < 120 )) || exit 1
    sleep 1
  done
  admin run e2e/mutations:listFixtureRunAttempts "$run_args" 2>/dev/null |
    jq -e '(.attempts | length) > 0' >/dev/null
  if [[ "$scenario" == backend-failure ]]; then
    docker stop -t 2 "$backend" >/dev/null
  else
    docker stop -t 2 "$browser_client" >/dev/null
    wait "$proof_pid" || true
    if retire_fixtures; then fixture=true; fi
    injected=true
    kill -TERM "$$"
  fi
fi

proof_code=0
wait "$proof_pid" || proof_code=$?
if grep -qx GROUPI_PROOF_INJECTED "$proof_log" && [[ "$scenario" == application-failure ]]; then
  injected=true
fi
if grep -qx GROUPI_PROOF_FIXTURE_RETIRED "$proof_log" && retire_fixtures; then
  fixture=true
fi
verify_delivery() {
  local list_args capture_started capture_state
  list_args=$(jq -c '. + {paginationOpts:{cursor:null,numItems:20}}' <<< "$run_args") || return
  capture_started=$SECONDS
  while true; do
    if capture_state=$(admin run deliveryCapture/queries:list "$list_args" 2>/dev/null |
      jq -er --arg run "$prefix" '
        if .isDone != true then "CAPTURE_PAGE_INCOMPLETE"
        else [.page[] | select(.runId == $run and .channel == "email") | .recipient] |
          if index("local-proof@test.groupi.gg") == null then "CAPTURE_SIGN_IN_MISSING"
          elif index("local-proof-invite@test.groupi.gg") == null then "CAPTURE_EVENT_INVITE_MISSING"
          else "CAPTURE_COMPLETE"
          end
        end
      '); then
      [[ "$capture_state" == CAPTURE_COMPLETE ]] && break
    else
      capture_state=CAPTURE_QUERY_FAILED
    fi
    if ((SECONDS - capture_started >= 20)); then
      case "$capture_state" in
        CAPTURE_PAGE_INCOMPLETE|CAPTURE_SIGN_IN_MISSING|CAPTURE_EVENT_INVITE_MISSING|CAPTURE_QUERY_FAILED)
          echo "$capture_state" ;;
      esac
      return 1
    fi
    sleep 1
  done
  admin run deliveryCapture/mutations:retire "$run_args" 2>/dev/null |
    jq -e '.complete == true' >/dev/null || return
  capture=true
}

if (( proof_code != 0 )); then
  if grep -qx GROUPI_PROOF_OBSERVER_ERROR_CONVEX_EXCEPTION "$proof_log"; then
    classify_backend_logs
  fi
  grep -E '^GROUPI_PROOF_STEP_(AUTH|ONBOARDING|CREATE|CREATE_DATE|CREATE_PERMISSIONS|CREATE_ADDONS|SYNC|SYNC_LOGIN|SYNC_SESSION|SYNC_VIEW|SYNC_EDIT|SYNC_SAVE|SYNC_LIVE|SYNC_RELOAD|INVITE|INVITE_SENT)$' "$proof_log" | tail -1 || true
  grep -E '^GROUPI_PROOF_SOCKET_(UPDATED|AUTH_ERROR|INITIAL_ONLY|NO_HEADER_VALUE|NO_HEADER_SUBSCRIPTION|NO_SOCKET)$' "$proof_log" | tail -1 || true
  grep -E '^GROUPI_PROOF_(SOCKET_AGE_(UNAVAILABLE|WITHIN_250MS|WITHIN_2S|OVER_2S)|MULTIPLE_HEADER_SOCKETS|OBSERVER_ERROR_(NONE|REACT_DEPTH|TRANSITION|MISSING_CONTEXT|CONVEX_EXCEPTION|INVALID_TIME|SCRIPT_LOAD|REACT_HOOKS|OTHER)|OBSERVER_(SOCKET_AUTH_ERROR|(SESSION|TOKEN)_(HTTP_(UNSEEN|OK|HTTP_4XX|HTTP_5XX|OTHER|NETWORK)|FAILURE_(UNSEEN|HTTP_4XX|HTTP_5XX|OTHER|NETWORK)))|OBSERVER_QUERY_FAILURE_(EVENT_HEADER|EVENT_ATTENDEES|EVENT_AVAILABILITY|EVENT_POST_FEED|ADDON_COMPLETION|EVENT_ADDONS|CURRENT_USER|OTHER_QUERY)_(AUTH_REQUIRED|ACCESS_DENIED|EVENT_NOT_FOUND|ARGUMENT_VALIDATION|READ_LIMIT|OTHER)|OBSERVER_SOURCE_(EVENT_HEADER|EVENT_MEMBERS|EVENT_POSTS|EVENT_DATA|EVENT_ROUTE|EVENT_SETTINGS|ADDON_RUNTIME|GROUP_HISTORY|AUTH_LAYOUT|CONVEX_PROVIDER|VISIBILITY_PROVIDER|GLOBAL_USER|REACT|CONVEX_CLIENT|BETTER_AUTH|MOTION|UNRESOLVED)|OBSERVER_VIEW_(EVENT_ERROR|EVENT_LOADING|EVENT_REDIRECT|EVENT_ROUTE|EVENT_LIST|EVENT_SUBPAGE|SIGN_IN|ONBOARDING|OTHER_ROUTE|UNAVAILABLE)|OBSERVER_TITLE_(ABSENT|MULTIPLE|ORIGINAL|UPDATED|OTHER|UNAVAILABLE))$' "$proof_log" || true
  if grep -qx GROUPI_PROOF_STEP_INVITE_SENT "$proof_log"; then
    verify_delivery || true
  fi
  grep -E '^GROUPI_PROOF_FAILURE_(EDIT_NOT_PERSISTED|EDIT_NOT_LIVE|SETTINGS_DENIED|STRICT_LOCATOR|NAVIGATION|HTTP_STATUS|TIMEOUT|UI_ASSERTION|SESSION_SETUP|UNKNOWN)$' "$proof_log" | tail -1 || true
  if grep -qx GROUPI_PROOF_OBSERVED_BACKEND_OUTAGE "$proof_log" && [[ "$scenario" == backend-failure ]]; then
    stage=backend-failure
    injected=true
  elif ! ready http://localhost:3210/version || ! ready http://localhost:3211/api/v2/health; then
    stage=backend-failure
  fi
  exit 1
fi

stage=capture-failure
phase=delivery-proof
verify_delivery

phase=complete
stage=passed
