#!/bin/bash
# Local, optional listeners. Never let a package's default unit bind all interfaces.
set -euo pipefail
cd "$(dirname "$0")/.."
export DEBIAN_FRONTEND=noninteractive
units=/etc/systemd/system
install_package() {
  local package=$1
  shift
  if ! dpkg-query -W -f='${Status}' "$package" 2>/dev/null | grep -qx 'install ok installed'; then
    systemctl mask "$@"
    apt-get update
    apt-get install -y --no-remove --no-install-recommends "$package"
  fi
}
install_package unbound unbound.service unbound-resolvconf.service
if [[ ! -s /usr/share/dns/root.key ]]; then apt-get install -y --no-remove dns-root-data; fi
install -d /etc/firewalla/services
/opt/firewalla/bin/node --no-addons standalone/unbound.js > /etc/unbound/openwalla.new
unbound-checkconf /etc/unbound/openwalla.new
mv /etc/unbound/openwalla.{new,conf}
install -m 0644 standalone/firewalla-unbound.service "$units/"
install -m 0644 standalone/firewalla-extra@.service "$units/"
systemctl daemon-reload
for service in time; do
  systemctl add-wants firewalla-network.service "firewalla-extra@$service.service"
done
