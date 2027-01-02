#!/bin/bash
# Only fixed unit paths can be restored. Never restore package-managed binaries.
set -euo pipefail
units=/etc/systemd/system
dir=$2/extras
ids=(time vpn1 vpn2 vpn3 ports balance pppoe publicip radius guest iptv mdns)
paths=("$units"/firewalla-{extra@,unbound}.service "$units/firewalla-extra@mdns.service.d/avahi.conf"
       /etc/unbound/openwalla.conf /etc/firewalla/services/packages.tsv)
for id in "${ids[@]}"; do paths+=("$units/firewalla-network.service.wants/firewalla-extra@$id.service"); done
inventory() {
  dpkg-query -W -f='${Package}\t${Version}\t${Architecture}\t${Status}\n' \
    wireguard-tools ppp freeradius igmpproxy avahi-daemon unbound dns-root-data chrony 2>/dev/null || :
}
case $1 in
  snapshot)
    mkdir -m 0700 "$dir"
    inventory >"$dir/packages"
    for p in "${paths[@]}"; do
      if [[ -e $p || -L $p ]]; then
        [[ -f $p || -L $p ]] || exit 1
        mkdir -p "$dir$(dirname "$p")"
        cp -a "$p" "$dir$p"
      fi
    done
    for id in "${ids[@]}"; do
      if systemctl is-active --quiet "firewalla-extra@$id.service"; then touch "$dir/$id"; fi
    done
    if systemctl is-active --quiet firewalla-unbound; then touch "$dir/unbound"; fi
    touch "$dir/saved" ;;
  restore)
    [[ -f $dir/saved ]] || exit 0
    for p in "${paths[@]}"; do
      if [[ -e $dir$p || -L $dir$p ]]; then cp -a --remove-destination "$dir$p" "$p"
      else rm -f -- "$p"; fi
    done
    systemctl daemon-reload
    if ! inventory | cmp -s - "$dir/packages"; then
      echo 'Package versions changed. Added packages and their default listener masks were retained. Review the APT history.' >&2
    fi
    if [[ -f $dir/restarting ]]; then bash "$0" restart "$2"; fi ;;
  restart)
    touch "$dir/restarting"
    if [[ -f $dir/unbound ]]; then systemctl restart firewalla-unbound; fi
    for id in "${ids[@]}"; do
      if [[ -f $dir/$id ]]; then systemctl restart "firewalla-extra@$id.service"; fi
    done ;;
  record)
    inventory > /etc/firewalla/services/packages.tsv.new
    mv /etc/firewalla/services/packages.tsv{.new,} ;;
  audit)
    for p in "${paths[@]}"; do [[ -s $p ]] || { echo "Missing service asset $p" >&2; exit 1; }; done
    for id in "${ids[@]}"; do
      [[ $(realpath "$units/firewalla-network.service.wants/firewalla-extra@$id.service") == "$units/firewalla-extra@.service" ]] || exit 1
    done
    for unit in firewalla-extra@.service firewalla-unbound.service; do
      cmp "$units/$unit" "/opt/firewalla/standalone/$unit"
    done
    for bin in /usr/bin/wg /usr/sbin/{pppd,freeradius,igmpproxy,avahi-daemon,unbound}; do
      [[ -x $bin ]] || { echo "Missing $bin" >&2; exit 1; }
      dpkg-query -S "$bin" >/dev/null 2>&1 || dpkg-query -S "${bin#/usr}" >/dev/null
    done
    inventory | diff -u /etc/firewalla/services/packages.tsv - || { echo 'Review changed packages before rerunning --phase16.' >&2; exit 1; }
    for pkg in wireguard-tools ppp freeradius igmpproxy avahi-daemon unbound dns-root-data; do
      [[ $(dpkg-query -W -f='${Status}' "$pkg") == 'install ok installed' ]] || exit 1
    done ;;
  *) exit 2 ;;
esac
