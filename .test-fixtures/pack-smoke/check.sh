#!/usr/bin/env bash
# Run from a checkout. PI_BIN may be an absolute path to a standalone Pi binary.
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
stage=$(mktemp -d "${TMPDIR:-/var/tmp}/ask-pack.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
(cd "$root" && npm pack --silent --pack-destination "$stage")
mkdir -p "$stage/consumer"
# Install the archive, not a symlink to the source working tree.
(cd "$stage/consumer" && npm init --yes >/dev/null && npm install --no-fund --no-audit "$stage"/*.tgz)
for scenario in mixed none denied ephemeral finalize; do
  TMPDIR="$stage" node "$root/.test-fixtures/pack-smoke/run.mjs" "$stage/consumer/node_modules/pi-audit-ask" "$scenario"
done
