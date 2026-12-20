# Sourced by the proof supervisor. Only a single sequential lane owns this tag.
# No runner cache, exported Docker layer, runtime container or volume is shared.
valid_cache_tag() {
  [[ $1 =~ ^groupi-suite-[a-f0-9]{20}$ ]]
}

restore_suite_image() {
  local tag=$1 expected=$2 target=$3 id metadata
  valid_cache_tag "$tag" || return 1
  id=$(docker image ls --no-trunc -q "$tag") || return 1
  [[ -n "$id" ]] || return 2
  [[ $id =~ ^sha256:[0-9a-f]{64}$ ]] || return 1
  metadata=$(docker image inspect --format '{{index .Config.Labels "groupi.proof.revision"}}' "$id") || return 1
  [[ $metadata == "$expected" ]] || return 1
  # Address the inspected image by digest even if its tag subsequently changes.
  docker image tag "$id" "$target" || return 1
}

discard_suite_image() {
  local tag=$1 remaining
  valid_cache_tag "$tag" || return 1
  # A cancelled build may never have created a tag.
  docker image rm "$tag" >/dev/null 2>&1 || true
  remaining=$(docker image ls -q "$tag") && [[ -z "$remaining" ]]
}

# The owner tracks phase and pull_pid so its EXIT trap can report or cancel.
prepare_proof_image() {
  local revision=$1 scratch=$2 build=$3 mode=$4 backend_image=$5 supervisor_image=$6
  local cache=${PROOF_IMAGE_CACHE:-}
  if [[ -n "$cache" ]]; then
    [[ "$mode" == suite ]] || exit 64
    if restore_suite_image "$cache" "$revision" "$build"; then
      return 0
    elif [[ $? != 2 ]]; then
      exit 1
    fi
  fi
  # Overlap the independent backend pull with archiving and the candidate build.
  docker pull "$backend_image" >/dev/null &
  pull_pid=$!
  (umask 022; git archive "$revision" | tar -x --no-same-permissions -C "$scratch")
  phase=build
  docker build --label "groupi.proof.revision=$revision" \
    -f "$scratch/scripts/local-browser-proof/Dockerfile" -t "$build" "$scratch" >/dev/null 2>&1
  phase=images
  wait "$pull_pid"
  pull_pid=
  # Docker's default builder may already have pulled the pinned base locally.
  docker image inspect "$supervisor_image" >/dev/null 2>&1 || docker pull "$supervisor_image" >/dev/null
  if [[ -n "$cache" ]]; then docker image tag "$build" "$cache"; fi
}
