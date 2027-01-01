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
  systemctl --no-reload disable "$network" "$guard" firewalla-watchdog.timer firewalla-blocked.timer firewalla-geoip.timer
  rm -f "$settings/network.json" "$settings/confirmed" "$settings/hardening.json"
  sync -f "$settings"
  if [[ $(cat "$checkpoint") != "$(cat /proc/sys/kernel/random/boot_id)" ]]; then
    mv -f "$checkpoint" "$settings/trial-reverted"
  else
    rm -f "$checkpoint"
  fi
  sync -f "$settings"
  echo 'Reverted trial networking. Ubuntu network configuration and observation services remain.'
}

failed() {
  trap - EXIT
  echo 'Setup failed. Restoring Ubuntu networking. Reboot if recovery cannot finish.' >&2
  systemctl stop firewalla-watchdog.timer firewalla-blocked.timer firewalla-geoip.timer firewalla-geoip.service firewalla-blocked.service || true
  systemctl stop "$network" "$guard" || exit 1
  recover
  touch "$stage/reverted"
  systemctl daemon-reload
  exit 1
}

healthy() {
  bash "$app/standalone/audit.sh" trial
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
  systemctl start firewalla-dns-policy firewalla-dns-plain firewalla-dns-native
  # --qos runs the complete device-controls installer and requires the queue test.
  echo '[7/8] Configuring device controls, LAN dashboard and selected features' > "$stage/progress"
  bash "$stage/installer" --qos
  bash "$stage/installer" --lan-web
  python3 -IB "$app/standalone/full-install.py" activate "$stage/features.json"
  healthy
  echo 'Test SSH, dashboard and Wi-Fi now. Reboot within 300 seconds to revert networking.'
  touch "$stage/testing"
  sleep 300
  healthy
  systemctl enable "$guard" "$network"
  systemctl is-enabled --quiet "$guard"
  systemctl is-enabled --quiet "$network"
  systemctl enable --now firewalla-watchdog.timer
  systemctl is-active --quiet firewalla-watchdog.timer
  sync -f "$settings"
  mv -f "$checkpoint" "$settings/trial-saved"
  trap - EXIT
  rm -f "$settings/setup-pending.json"
  sync -f "$settings"
  touch "$stage/kept"
  echo 'Network settings kept. Boot startup enabled.'
}

case ${1:-} in
  recover) recover ;;
  trial) trial ;;
  *) exit 2 ;;
esac
