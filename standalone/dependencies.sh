#!/usr/bin/env bash
# Fetch only the Gold dependency revision pinned by this checkout. No npm scripts.
set -euo pipefail
cd "$(dirname "$0")/.."
rev=$(cat scripts/NODE_MODULES_REVISION.gold)
[[ $rev =~ ^[0-9a-f]{40}$ ]] || exit 1
dest=".standalone/$rev"
if [[ ! -e "$dest" ]]; then
  mkdir -p .standalone
  tmp=$(mktemp -d .standalone/fetch.XXXXXXXX)
  git init -q "$tmp"
  git -C "$tmp" fetch -q --depth=1 https://github.com/firewalla/fnm.node8.x86_64 "$rev"
  git -C "$tmp" checkout -q --detach "$rev"
  mv "$tmp" "$dest"
fi
[[ $(git -C "$dest" rev-parse HEAD) == "$rev" && -f "$dest/node_modules/redis/package.json" ]]
echo "Dependencies ready at $dest/node_modules"
