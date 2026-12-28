#!/usr/bin/env bash
# Sourced by the Ubuntu installer. Never add a persistent system-wide repository.
choose_interface() {
  local nic=$1
  if [[ $nic == auto ]]; then
    local -a candidates
    mapfile -t candidates < <(ip -o link show up | awk -F': ' '{split($2,n,"@"); if(n[1]!="lo")print n[1]}')
    [[ ${#candidates[@]} == 1 ]] || die 'Specify a single interface with --zeek NAME (see ip -br link)'
    nic=${candidates[0]}
  fi
  [[ $nic =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,14}$ && $nic != lo && $nic != any &&
     -d /sys/class/net/$nic ]] || die "Invalid capture interface: $nic"
  printf '%s\n' "$nic"
}

install_zeek() {
  local repo="https://download.opensuse.org/repositories/security:/zeek/xUbuntu_$VERSION_ID/"
  local dir="$work/zeek-apt"
  if systemctl is-active --quiet brofish.service || systemctl is-active --quiet zeek.service; then
    die 'Another capture service is active. Leaving it untouched.'
  fi
  if dpkg-query -W -f='${Status}' zeek-8.0-core 2>/dev/null | grep -qx 'install ok installed'; then
    [[ -x /opt/zeek/bin/zeek ]] || die 'Repair the existing Zeek core package first'
    return 0
  fi
  [[ ! -e /opt/zeek/bin/zeek ]] || die 'Existing unmanaged Zeek installation found'
  chmod 0711 "$work"
  install -d -m 0755 "$dir" "$dir/lists"
  install -d -m 0755 -o _apt "$dir/packages"
  curl -q -fsSL --proto '=https' --proto-redir '=https' --retry 3 "${repo}Release.key" -o "$dir/zeek.asc"
  [[ $(digest "$dir/zeek.asc") == 909acf470dcfc539f362af9a4b565bb803702d579976a238fbe2eef284a78a1e ]] ||
    die 'Zeek signing key changed. Verify it before updating the installer.'
  printf 'deb [arch=amd64 signed-by=%s/zeek.asc] %s /\n' "$dir" "$repo" > "$dir/zeek.list"
  # Only the download uses the Zeek source. Resolve dependencies with Ubuntu.
  (
    cd "$dir/packages"
    local -a opt=(-o "Dir::Etc::sourcelist=$dir/zeek.list" -o Dir::Etc::sourceparts=-
      -o "Dir::State::lists=$dir/lists" -o APT::Get::List-Cleanup=false)
    apt-get "${opt[@]}" update
    apt-get "${opt[@]}" download zeek-8.0-core:amd64
    apt-get install -y --no-remove --no-install-recommends ./zeek-8.0-core_*_amd64.deb
  )
  chmod 0700 "$work"
}

activate_zeek() {
  local config=/etc/firewalla/zeek-interface unit=firewalla-zeek.service was_active=0 was_enabled=0
  if systemctl is-active --quiet "$unit"; then was_active=1; fi
  if systemctl is-enabled --quiet "$unit" 2>/dev/null; then was_enabled=1; fi
  if [[ -f $config ]]; then cp "$config" "$work/old-interface"; fi
  printf '%s\n' "$1" > "$work/interface"
  install -m 0644 "$work/interface" "$config"
  if systemctl restart "$unit"; then
    for _ in {1..45}; do
      systemctl is-active --quiet "$unit" || break
      if grep -qs '"state":"running"' /run/firewalla-zeek/status.json; then
        systemctl enable "$unit"
        echo "Zeek heartbeat received on $1. Logs: /var/log/firewalla-zeek/"
        return 0
      fi
      sleep 2
    done
  fi
  journalctl -u "$unit" -n 15 --no-pager >&2 || true
  systemctl stop "$unit" || true
  if [[ -f $work/old-interface ]]; then install -m 0644 "$work/old-interface" "$config"; else rm -f "$config"; fi
  if (( !was_enabled )); then systemctl disable "$unit" || true; fi
  if (( was_active )); then systemctl restart "$unit" || true; fi
  die 'Zeek failed readiness. The dashboard and observation services remain installed.'
}
