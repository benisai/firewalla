#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export FIREWALLA_HOME="$PWD"
export FIREROUTER_HOME="${FIREROUTER_HOME:-$PWD/firerouter}"
export FIREWALLA_STANDALONE=1
node -e 'if (+process.versions.node.split(".")[0] !== 24) throw Error("Use Node.js 24 for this profile")'
case "${1:-}" in
  router) entry="$FIREROUTER_HOME/service/bin/main.js" ;;
  api|main|monitor|speed)
    export NODE_PATH="$PWD/.standalone/$(cat scripts/NODE_MODULES_REVISION.gold)/node_modules"
    [[ -f "$NODE_PATH/redis/package.json" ]] || { echo "Run bash standalone/dependencies.sh first" >&2; exit 1; }
    if [[ $1 == api ]]; then entry="$PWD/api/bin/www";
    elif [[ $1 == monitor || $1 == speed ]]; then entry="$PWD/standalone/$1.js";
    else entry="$PWD/net2/main.js"; fi ;;
  *) echo "Usage: bash standalone/start.sh router|main|api|monitor" >&2; exit 2 ;;
esac
# An unmodified router checkout would start the appliance network stack.
grep -q 'process.env.FIREWALLA_STANDALONE' "$entry" || { echo "Standalone entry point missing: $entry" >&2; exit 1; }
exec node --no-addons "$entry"
