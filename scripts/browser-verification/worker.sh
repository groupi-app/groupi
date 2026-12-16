#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${GROUPI_VERIFICATION_CONFIG:?Absolute trusted worker config path required}"
# Resolve the lock path from the same config used for the SQLite database.
state_directory="$(node -e '
  const fs = require("node:fs");
  const path = require("node:path");
  const config = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  if (!path.isAbsolute(config.stateDirectory) || /[\r\n]/.test(config.stateDirectory)) process.exit(1);
  process.stdout.write(config.stateDirectory);
' "$GROUPI_VERIFICATION_CONFIG")"
mkdir -p -- "$state_directory"
# Keep provider operations serialized with the independently scheduled sweep.
exec flock --exclusive "$state_directory/provider.lock" node "$(dirname "$0")/worker.mjs" "$@"
