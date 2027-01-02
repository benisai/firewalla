#!/bin/bash
# Installed profile checks. Never start services, apply policies or query external hosts.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset NODE_OPTIONS NODE_PATH REDISCLI_AUTH
checks=$(cd "$(dirname "$0")" && pwd -P)
app=/opt/firewalla
fail() { echo "Firewalla audit: $*" >&2; exit 1; }
tools() {
  local cmd
  for cmd in python3 curl openssl git tar xz flock unshare runuser setpriv ip ss tc netplan \
    iptables iptables-restore ip6tables ip6tables-restore nft ipset dnsmasq dig ping iperf3 \
    redis-server redis-cli sysctl systemctl systemd-notify systemd-run sha256sum; do
    command -v "$cmd" >/dev/null || fail "Missing command $cmd"
  done
  [[ -s /usr/share/nmap/nmap-mac-prefixes ]] || fail 'Missing nmap-common vendor database'
}
prepared() {
  tools
  local f
  for f in /opt/zeek/bin/zeek "$app"/bin/{node,dnsmasq-firewalla,dnscrypt-proxy} "$app/standalone/adblock.sh"; do
    [[ -x $f ]] || fail "Missing executable $f"
  done
  for f in /etc/firewalla/doh/{cloudflare,google,quad9}.toml \
    /etc/systemd/system/firewalla-network.service.d/{adblock,doh}.conf \
    /etc/systemd/system/firewalla-{dns-policy,dns-plain,dns-native,doh@}.service; do
    [[ -s $f ]] || fail "Missing configuration $f"
  done
  [[ $(redis-cli -h 127.0.0.1 ping) == PONG ]] || fail 'Local Redis unavailable'
  "$app/bin/dnsmasq-firewalla" --test --conf-file=/dev/null
  echo 'Runtime tools, native DNS, DoH profiles and Redis verified.'
}
live() {
  local svc
  export NODE_PATH="$app/firerouter/node_modules"
  cd "$app"
  for svc in firewalla-{network,hardening,zeek,lan-web,dns-policy,dns-plain,dns-native,adblock-ui}.service \
    firewalla-{device,adblock-ui}.socket firewalla-{schedule,adblock,family,geoip,blocked}.timer \
    firewalla@{api,router,main,monitor,speed}.service redis-server.service; do
    systemctl is-active --quiet "$svc" || fail "$svc is not active"
    case "$svc" in
      firewalla-network.service|firewalla-hardening.service) if [[ $1 == trial ]]; then continue; fi ;;
      firewalla-dns-plain.service) continue ;; # pulled in by DNS policy
    esac
    systemctl is-enabled --quiet "$svc" || fail "$svc is not enabled"
  done
  [[ -f /run/firewalla-dns-policy/native ]] || fail 'Native DNS redirection missing'
  [[ $(cat /proc/sys/net/ipv4/ip_forward) == 1 ]] || fail 'IPv4 forwarding disabled'
  iptables -w 5 -C FORWARD -j FIREWALLA_FWD
  iptables -w 5 -C INPUT -j FIREWALLA_IN
  ip6tables -w 5 -C FORWARD -j FIREWALLA6_FWD
  ip6tables -w 5 -C INPUT -j FIREWALLA6_IN
  "$app/bin/node" --no-addons "$app/standalone/dns-policy.js" probe
  "$app/bin/node" --no-addons -e '
    const fs=require("node:fs");
    const read=f=>JSON.parse(fs.readFileSync(f,"utf8"));
    const {execFileSync}=require("node:child_process");
    const {lan,network,gateway}=require("./standalone/lan-web").profile();
    const plan=require("./firerouter/core/ubuntu").render(read("/etc/firewalla/network.json"));
    execFileSync("iptables",["-w","5","-t","nat","-C","POSTROUTING",...plan.nat]);
    execFileSync("iptables",["-w","5","-C","FIREWALLA_FWD","-i",lan,"-o",plan.wan,"-s",network,"-j","FIREWALLA_POLICY"]);
    const doh=require("./standalone/doh").status();
    if (!doh.ready || (doh.provider!=="off" && !doh.running)) throw Error("DoH routing is not ready");
    const z=read("/run/firewalla-zeek/status.json");
    const dns=read("/run/firewalla-dns-native/hits.json");
    if (dns.gateway!==gateway || z.interface!==lan || z.state!=="running" || z.flowError ||
        ![z,dns].every(s=>Number.isFinite(s.checkedAt) && Math.abs(Date.now()-s.checkedAt)<60000))
      throw Error("Missing fresh LAN capture or native DNS audit");
  '
  [[ $(curl -q --noproxy '*' --max-time 5 -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8838/v1/system/status) == 401 ]] ||
    fail 'Dashboard authentication check failed'
  echo 'Router, firewall, DNS, Zeek, application services and timers verified.'
}
case "${1:-}" in
  tools) tools ;;
  prepared) prepared ;;
  trial)
    cd "$app"
    NODE_PATH="$app/firerouter/node_modules" "$app/bin/node" --no-addons "$checks/security.js"
    live trial ;;
  installed|security)
    [[ -f $app/.firewalla-managed && ! -e /etc/firewalla/safeguard-checkpoint ]] || fail 'Complete managed setup first'
    cd "$app"
    bin/node --no-addons "$checks/bundle-integrity.js"
    NODE_PATH="$app/firerouter/node_modules" bin/node --no-addons "$checks/security.js"
    if [[ $1 == security ]]; then exit 0; fi
    if [[ -f standalone/watchdog.js ]]; then
      systemctl is-enabled --quiet firewalla-watchdog.timer || fail 'Watchdog timer disabled'
      systemctl is-active --quiet firewalla-watchdog.timer || fail 'Watchdog timer inactive'
      if systemctl is-failed --quiet firewalla-watchdog.service; then fail 'Watchdog failed. Check its journal'; fi
    fi
    if [[ -f standalone/updates.py ]]; then
      systemctl is-enabled --quiet firewalla-update-recover.service || fail 'Update boot recovery disabled'
      systemctl is-enabled --quiet firewalla-update.timer || fail 'Update checks disabled'
      systemctl is-active --quiet firewalla-update.timer || fail 'Update timer inactive'
      [[ -s /var/lib/firewalla-updates/status.json && ! -e /var/lib/firewalla-updates/private/pending.json ]] ||
        fail 'Check software update recovery state'
    fi
    prepared
    if [[ -f /etc/firewalla/services/packages.tsv ]]; then bash "$checks/service-upgrade.sh" audit /run; fi
    NODE_PATH="$app/firerouter/node_modules" FIREWALLA_STANDALONE=1 \
      unshare --net bin/node --no-addons standalone/check-runtime.js full
    if [[ -f /etc/firewalla/vlans.json ]]; then
      NODE_PATH="$app/firerouter/node_modules" bin/node --no-addons -e '
        const {items}=require("./standalone/vlans").handle("list");
        if (items.some(v=>v.status!==(v.enabled?"enabled":"disabled")))
          throw Error("Saved VLAN settings differ from live interfaces");
        console.log(items.length+" VLAN profiles verified.");
      '
    fi
    live installed ;;
  *) exit 2 ;;
esac
