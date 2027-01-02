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
if ! command -v wg >/dev/null; then
  apt-get update
  apt-get install -y --no-install-recommends --no-remove wireguard-tools
fi
if ! command -v pppd >/dev/null; then
  apt-get update
  apt-get install -y --no-install-recommends --no-remove ppp
fi
install_package freeradius freeradius.service
install_package igmpproxy igmpproxy.service
install_package avahi-daemon avahi-daemon.service avahi-daemon.socket
install -d -m 0755 "$units/firewalla-extra@mdns.service.d"
cat >"$units/firewalla-extra@mdns.service.d/avahi.conf" <<'UNIT'
[Unit]
ConditionPathExists=!/run/avahi-daemon/pid
[Service]
RuntimeDirectory=avahi-daemon
UNIT
install_package unbound unbound.service unbound-resolvconf.service
if [[ ! -s /usr/share/dns/root.key ]]; then apt-get install -y --no-remove dns-root-data; fi
install -d /etc/firewalla/services
/opt/firewalla/bin/node --no-addons standalone/unbound.js > /etc/unbound/openwalla.new
unbound-checkconf /etc/unbound/openwalla.new
mv /etc/unbound/openwalla.{new,conf}
install -m 0644 standalone/firewalla-unbound.service "$units/"
install -m 0644 standalone/firewalla-extra@.service "$units/"
systemctl daemon-reload
for service in time vpn1 vpn2 vpn3 ports balance pppoe publicip radius guest iptv mdns; do
  systemctl add-wants firewalla-network.service "firewalla-extra@$service.service"
done
bash standalone/service-upgrade.sh record /run
