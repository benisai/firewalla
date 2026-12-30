#!/bin/bash
# Stage only the selected Firewalla binary, keeping the portable installer small.
set -euo pipefail
app=/opt/firewalla
units=/etc/systemd/system
dest=/etc/firewalla/doh
drop=firewalla-network.service.d/doh.conf
svc=firewalla-doh@.service
rev=010558d62108be7a023d370cb873bb6567069316
arch=$(uname -m)
case "$arch" in
  x86_64) sha=1e6a7b66289c6ba70b49415b4862ebbd73f7e5268147eb073b7274e230bc6946 ;;
  aarch64) sha=869714ce931aedf940f4dae03891b0916c2fe0af8055174fc652ca84d9a477b7 ;;
  *) echo 'Unsupported DoH architecture' >&2; exit 1 ;;
esac
for f in "$drop" "$svc"; do
  if [[ -e $units/$f || -L $units/$f ]]; then
    [[ ! -L $units/$f ]] && cmp -s "$units/$f" "$app/standalone/${f##*/}" || { echo "Unexpected $f" >&2; exit 1; }
  fi
done
[[ ! -L $dest && ! -L /etc/firewalla/adblock/upstream && ! -L $app/bin/dnscrypt-proxy ]]
dir=$(mktemp -d /opt/.firewalla-doh.XXXXXXXX)
trap 'rm -rf -- "$dir"' EXIT
cd "$dir"
chmod 0711 .
if [[ -f $app/bin/dnscrypt-proxy ]] && echo "$sha  $app/bin/dnscrypt-proxy" | sha256sum --status -c -; then
  cp "$app/bin/dnscrypt-proxy" proxy
else
  curl -qfsSL --proto '=https' --retry 3 --max-time 120 \
    "https://raw.githubusercontent.com/benisai/firewalla/$rev/extension/dnscrypt/dnscrypt.$arch" -o proxy
fi
echo "$sha  proxy" | sha256sum -c -
chmod 0755 proxy
for name in cloudflare google quad9; do
  "$app/bin/node" --no-addons "$app/standalone/doh.js" render "$name" > "$name.toml"
  runuser -u nobody -- "$dir/proxy" -config "$dir/$name.toml" -check
done
install -d -m 0755 "$dest"
for f in *.toml; do mv -f "$f" "$dest/$f"; done
mv -f proxy "$app/bin/dnscrypt-proxy"
install -m 0644 "$app/standalone/$svc" "$units/$svc"
install -D -m 0644 "$app/standalone/doh.conf" "$units/$drop"
systemctl daemon-reload
if [[ ${1:-} == clean ]]; then echo 'DoH profiles verified. Provider selection is optional.'
else echo 'DoH controls installed. On an existing router reboot once before selecting a provider in Network.'; fi
