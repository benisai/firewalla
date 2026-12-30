#!/usr/bin/env bash
# Only a new router profile is permitted. Netplan and iptables changes are volatile.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset NODE_OPTIONS
app=/opt/firewalla
settings=/etc/firewalla
checkpoint=$settings/safeguard-checkpoint
stage=/run/firewalla-setup
network=firewalla-network.service
guard=firewalla-hardening.service

recover() {
  [[ -f $checkpoint ]] || return 0
  # Never wait on early boot jobs or apply Netplan here. /run is fresh at boot.
  systemctl --no-reload disable "$network" "$guard"
  rm -f "$settings/network.json" "$settings/confirmed" "$settings/hardening.json"
  sync -f "$settings"
  rm -f "$checkpoint"
  sync -f "$settings"
  echo 'Reverted trial networking. Ubuntu network configuration and observation services remain.'
}

failed() {
  trap - EXIT
  echo 'Setup failed. Restoring Ubuntu networking. Reboot if recovery cannot finish.' >&2
  systemctl stop "$network" "$guard" || exit 1
  recover
  systemctl daemon-reload
  exit 1
}

healthy() {
  local service
  for service in "$network" "$guard" firewalla-device.socket firewalla-schedule.timer firewalla-dns-policy firewalla-dns-plain firewalla-lan-web firewalla-zeek firewalla@{api,router,main,monitor,speed}; do
    systemctl is-active --quiet "$service" || return 1
  done
  "$app/bin/node" --no-addons "$app/standalone/dns-policy.js" probe
  [[ $(cat /proc/sys/net/ipv4/ip_forward) == 1 ]]
}

trial() {
  [[ -f $checkpoint && $(cat "$checkpoint") == "$(cat /proc/sys/kernel/random/boot_id)" ]]
  trap failed EXIT
  trap 'trap - EXIT; exit 1' TERM INT HUP
  export NODE_PATH="$app/firerouter/node_modules"
  install -m 0600 "$stage/network.json" "$settings/network.json"
  # The single checkpoint replaces both legacy confirmation timers for this install.
  sha256sum "$settings/network.json" | cut -d' ' -f1 > "$settings/confirmed"
  unshare --net "$app/bin/node" --no-addons "$app/standalone/hardening.js" wizard "$stage/admin.json"
  systemctl start "$guard"
  systemctl start "$network"
  bash "$stage/installer" --device-controls
  bash "$stage/installer" --lan-web
  systemctl start firewalla-dns-policy firewalla-dns-plain
  healthy
  echo 'Test SSH, dashboard and Wi-Fi now. Reboot within 300 seconds to revert networking.'
  touch "$stage/testing"
  sleep 300
  healthy
  systemctl enable "$guard" "$network"
  sync -f "$settings"
  rm "$checkpoint"
  trap - EXIT
  sync -f "$settings"
  touch "$stage/kept"
  echo 'Network settings kept. Boot startup enabled.'
}

case ${1:-} in
  recover) recover ;;
  trial) trial ;;
  *) exit 2 ;;
esac
