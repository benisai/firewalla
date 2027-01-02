#!/usr/bin/env bash
# Run in the modified checkout, or use --bundle to make a transferable installer.
set -euo pipefail
self=$(cd "$(dirname "$0")" && pwd -P)/$(basename "$0")
base=$(dirname "$self")
payload='' # replaced by --bundle
work=
adModules=(extension/dnscrypt/{config.js,defaultServers.json,dnscrypt.template.toml,LICENSE} standalone/{bypass.js,family.js,firewalla-family.service,firewalla-family.timer,install-doh.sh,doh.js,doh.conf,firewalla-doh@.service,public-address.js,subscriptions.js,dns-history.js,native-build.sh,native-dns.js,firewalla-dns-native.service,adblock-ui.js,adblock-stats.js,firewalla-adblock-ui.socket,firewalla-adblock-ui.service,dns-policy.js,lan-web.js,firewalla-dns-policy.service,firewalla-dns-plain.service} sensor/{adblockCore,dnsAuditCore,familyCore}.js sensor/safe-search.json util/domainRules.js standalone/{adblock.js,adblock.sh,adblock.conf,firewalla-adblock.service,firewalla-adblock.timer})
lanModules=(standalone/vpn-routing.js standalone/openvpn.js standalone/firewalla-openvpn@.service extension/vpnclient/OvpnConfig.js vpn/Default.txt vpn/server_config.txt extension/vpnclient/wgProfile.js standalone/wireguard.js extension/wireguard/render.js firerouter/plugins/interface/wg_mtu.js net2/hostsFile.js standalone/local-dns.js firerouter/plugins/interface/sub_prefix.js firerouter/core/ipv6.js standalone/{ipv6.js,firewalla-ipv6.service} extension/portforward/rules.js standalone/nat.js extension/dnsmasq/reservation.js standalone/addressing.js firerouter/core/ubuntu.js firerouter/util/{route_args,policy_rule}.js standalone/{policy-routing.js,standby.js,firewalla-standby.service} firerouter/core/{failback,standby,forwarding,vlan_lan}.js standalone/{segments.js,routed-lan.js,firewalla-vlan@.service})
flowModules=(net2/{flowStats,zeekRecords,flowEndpoints}.js standalone/zeek/{fingerprints,flows,history}.js)
hostModules=(standalone/identity.js sensor/detectionCore.js util/WlanVendorInfo.js net2/{HostRecords,hostIdentity}.js sensor/neighbor6.js standalone/hosts.js)
routerModules=(firerouter/util/{validation,wan_names}.js firerouter/plugins/{registry,interface/link,dns/render}.js
  firerouter/sensors/wan_probe.js firerouter/core/{interface_queries,validate_config,standalone,ubuntu}.js)
progress() {
  if (( interactive )); then printf '\n[%s/8] %s\n' "$1" "$2"; fi
}
cleanup() {
  if [[ -n $work && -d $work ]]; then rm -rf -- "$work"; fi
}
trap cleanup EXIT
die() { echo "Firewalla: $*" >&2; exit 1; }
digest() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | awk '{print $1}'
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}
sources() {
  local dest=$1 staged
  if [[ -n $payload ]]; then
    sed '1,/^# FIREWALLA_PAYLOAD$/d' "$self" | openssl base64 -d > "$work/app.tar.gz"
    [[ $(digest "$work/app.tar.gz") == "$payload" ]] || die 'Damaged application archive'
    mkdir "$dest"
    tar -xzf "$work/app.tar.gz" -C "$dest"
  else
    staged=$(FIREWALLA_STAGE_PARENT="$work" bash "$base/stage.sh" --sources)
    mv "$staged" "$dest"
  fi
  local pin
  # Also check assets used only by the clean path, not just incremental updates.
  for f in "${lanModules[@]}" firerouter/plugins/interface/vlan.js standalone/{vlans.js,watchdog.js,firewalla-watchdog.service,firewalla-watchdog.timer,audit.sh,bundle-integrity.js,security.js,admin.js,start.sh,firewalla@.service,firewalla-network.service,firewalla-api.conf,monitor.conf,speed.conf,speed.js,main.js,sensors.js,policies.js,policies.example.json} \
    api/{app-local.js,local-server.js,routes/dashboard.js,public/dashboard/local.html,public/dashboard/js/local.js,public/dashboard/css/{bootstrap.min,local}.css} \
    alarm/PolicyCore.js sensor/{leaseHost,speedResults}.js net2/{Constants,Iptables,isMacAddress,networkInfo}.js util/hostNames.js \
    firerouter/{core/ubuntu-network.js,plugins/dhcp/render.js,plugins/nat/masquerade.js,etc/dnsmasq.dns.conf.template,network/ubuntu.example.json} \
    standalone/zeek/hooks/{dns-mac-logging.zeek,vlan-logging.zeek,{bro-heartbeat,bro-long-connection,well-known-server-ports}/{__load__,main}.zeek}; do
    [[ -s "$dest/$f" ]] || die "Missing clean installation asset $f"
  done
  [[ -x $dest/standalone/adblock.sh ]] || die 'Ad Block helper must be executable'
  for f in standalone/install-services.sh standalone/unbound.js standalone/firewalla-unbound.service extension/unbound/unbound.template.conf standalone/services.js standalone/lan-time.js standalone/firewalla-extra@.service standalone/lan-mdns.js firerouter/plugins/mdns_reflector/default_avahi_daemon_config standalone/iptv.js standalone/guest.js extension/captiveportal/pages/layout.html extension/captiveportal/pages/login.html standalone/radius-local.js standalone/public-ip.js standalone/pppoe.js firerouter/etc/ppp.conf.template standalone/balance.js standalone/port-lan.js standalone/vlan-vpn.js standalone/path-audit.js standalone/network-recovery.js standalone/service-health.js standalone/service-upgrade.sh standalone/management.js standalone/budgets.js standalone/discovery.js standalone/insights.js standalone/exposure.js standalone/geo-inbound.js standalone/blocked.js sensor/aclRecord.js sensor/RuleStat.js standalone/rule-stats.js sensor/retentionCore.js "${adModules[@]}" "${flowModules[@]}" "${hostModules[@]}" "${routerModules[@]}" standalone/diagnostics.js alarm/PolicyMatch.js standalone/intrusion.js standalone/protect.js standalone/public-address.js alarm/ActiveProtectCore.js standalone/quotas.js sensor/dataPlanCore.js standalone/geo.js control/CountryCore.js vendor_lib/geoip-lite/countryRecord.js standalone/geoip-country.dat standalone/geoip-country6.dat standalone/geo-update.js standalone/GEOIP-LICENSE.md standalone/firewalla-blocked.service standalone/firewalla-blocked.timer standalone/firewalla-geoip.service standalone/firewalla-geoip.timer extension/countryCodes/en.json standalone/{backup,runtime,system,check-runtime}.js net2/{Firewalla,InterfaceView,SysManager}.js \
    platform/{PlatformLoader,UbuntuPlatform}.js firerouter/platform/PlatformLoader.js \
    standalone/lan-web.js standalone/firewalla-lan-web.service standalone/firewalla-wan-web.service standalone/quarantine.js standalone/quarantine.conf standalone/{updates.py,firewalla-update@.service,firewalla-update.timer,firewalla-update-recover.service} standalone/wizard.py standalone/full-install.py standalone/release.py standalone/safeguard.sh standalone/firewalla-recover.service alarm/AlarmCore.js standalone/alerts.js standalone/system-log.js net2/QoSCore.js standalone/qos.js alarm/CategoryDomain.js standalone/apps.js standalone/app-domains.json net2/DomainLookup.js standalone/custom-rules.js net2/TagCore.js standalone/groups.js alarm/ScheduleCore.js standalone/firewalla-schedule.timer standalone/firewalla-schedule.service standalone/device.conf standalone/firewalla-device.socket standalone/firewalla-device@.service standalone/hardening.js standalone/firewalla-hardening.service standalone/preflight.py standalone/lan.js standalone/monitor.js sensor/pingStats.js sensor/linkRates.js; do
    [[ -s "$dest/$f" ]] || die "Missing Ubuntu test file $f"
  done
  for f in setup.sh capture.js flows.js history.js probe.js local.zeek firewalla-zeek.service; do
    [[ -s "$dest/standalone/zeek/$f" ]] || die "Missing Zeek component $f"
  done
  for f in geoip-country.dat geoip-country6.dat; do
    grep -Fq "digest:'$(digest "$dest/standalone/$f")'" "$dest/standalone/geo-update.js" ||
      die "GeoIP checksum mismatch for $f"
  done
  pin=$(cat "$dest/scripts/NODE_MODULES_REVISION.gold")
  [[ $pin =~ ^[0-9a-f]{40}$ && ! -e "$dest/.standalone/$pin" && -f $dest/standalone/dependencies.sh ]] ||
    die 'Invalid dependency staging directory'
  [[ $(readlink "$dest/firerouter/node_modules") == "../.standalone/$pin/node_modules" ]] ||
    die 'Incorrect FireRouter dependency link'
  for f in api/bin/www net2/main.js firerouter/service/bin/main.js standalone/monitor.js standalone/speed.js; do
    grep -q 'process.env.FIREWALLA_STANDALONE' "$dest/$f" || die "Missing standalone support in $f"
  done
}
install_updates() {
  local dir=/var/lib/firewalla-updates
  install -d -m 0755 "$dir" "$dir/feed"
  install -d -m 0700 "$dir/private"
  install -m 0644 "$app/standalone/"firewalla-update{.timer,@.service,-recover.service} "$units/"
  local kind=${install_kind:-managed}
  if (( interactive )) && [[ -f /etc/firewalla/setup-pending.json ]]; then kind=clean; fi
  python3 -IB "$app/standalone/updates.py" init "$kind"
  systemctl daemon-reload
  systemctl enable firewalla-update-recover.service
  systemctl enable --now firewalla-update.timer
}
launch_trial() {
  local stage=/run/firewalla-setup marker=/etc/firewalla/safeguard-checkpoint
  local helper=$app/standalone/safeguard.sh
  "$app/bin/node" --no-addons "$app/firerouter/core/ubuntu.js" "$work/network.json" >/dev/null
  install -d -m 0700 "$stage"
  python3 -IB -c 'import json,sys; print(next(iter(json.load(open(sys.argv[1]))["dhcp"].values()))["gateway"])' "$work/network.json" > "$stage/gateway"
  install -m 0600 "$work/network.json" "$work/admin.json" "$work/features.json" "$stage/"
  install -m 0600 "$work/installer" "$stage/installer"
  install -m 0644 "$app/standalone/"firewalla-{recover,hardening,watchdog}.service "$app/standalone/firewalla-watchdog.timer" "$units/"
  systemctl daemon-reload
  systemctl enable firewalla-recover.service
  python3 -IB "$app/standalone/preflight.py" --record-boot "$self" "$install_kind" "$stage/network.json"
  sync -f "$units"
  # A power cut must leave either no network changes or a durable recovery marker.
  (set -C; umask 077; cat /proc/sys/kernel/random/boot_id > "$marker")
  sync -f "$marker"
  echo 'Activating the router. If SSH disconnects, reconnect and check sudo journalctl -fu firewalla-trial'
  echo 'Reboot before the checkpoint clears to revert. Disconnecting SSH alone will keep the settings.'
  flock -u 9
  systemd-run --unit=firewalla-trial --collect --service-type=exec /bin/bash "$helper" trial
  local last='' step
  while [[ ! -e $stage/kept ]]; do
    if [[ -s $stage/progress ]]; then
      step=$(cat "$stage/progress")
      if [[ $step != "$last" ]]; then echo "$step"; last=$step; fi
    fi
    if [[ -e $stage/testing ]]; then
      progress 8 'Firewall active. Testing for 300 seconds.'
      echo "LAN dashboard: http://$(cat "$stage/gateway")/"
      echo 'Sign in with your Openwalla password or existing owner key.'
      echo '300-second test window started. Check a new SSH login, dashboard, DHCP, DNS and internet now.'
      echo 'Reboot to revert or leave powered on to keep. No confirmation needed.'
      local started=$SECONDS remaining
      python3 -IB "$app/standalone/full-install.py" report || echo 'Optional status report unavailable.'
      while [[ -e $marker ]] && systemctl is-active --quiet firewalla-trial; do
        remaining=$((300 - SECONDS + started))
        if (( remaining > 0 )); then printf '\rApproximately %3d seconds remaining ' "$remaining"; fi
        sleep 1
      done
      echo
      break
    fi
    systemctl is-active --quiet firewalla-trial || break
    sleep 1
  done
  for _ in {1..5}; do
    if [[ -e $stage/kept ]]; then
      echo 'Setup saved. Routing, firewall, Zeek and watchdog enabled at boot.'
      python3 -IB "$app/standalone/full-install.py" report || echo 'Optional status report unavailable.'
      echo 'After a planned reboot, run sudo bash install-firewalla-ubuntu.sh --reboot-check.'
      return 0
    fi
    sleep 1
  done
  die 'Trial did not finish. Check sudo journalctl -u firewalla-trial and reboot if the checkpoint remains.'
}
# Match the running public assets to this installer without reading credentials.
check_dashboard() {
  local assets=$1 url=http://127.0.0.1:8838 file route code
  local -a client=(curl -q --noproxy '*' --max-time 5 --max-filesize 4194304 -sS)
  for file in local.html css/bootstrap.min.css css/local.css js/local.js; do
    route=$file
    if [[ $file == local.html ]]; then route=; fi
    code=$("${client[@]}" -o "$work/served" -w '%{http_code}' "$url/dashboard/$route") ||
      die 'Cannot read the local dashboard. Check firewalla@api.'
    [[ $code == 200 ]] && cmp -s "$assets/$file" "$work/served" ||
      die "Dashboard $file differs from this installer or is unavailable (HTTP $code)"
  done
  for route in dashboard/json/stats.json v1/system/status v1/system/resources v1/traffic/24/interface/lan0 \
      v1/app-usage/24/all v1/security-events v1/flows/self v1/system/diagnostics v1/budgets v1/notifications v1/alerts; do
    code=$("${client[@]}" -o /dev/null -w '%{http_code}' "$url/$route") ||
      die "Cannot check $route"
    [[ $code == 401 ]] || die "Expected login protection on $route, received HTTP $code"
  done
  echo 'Openwalla assets match this installer. All checked local data requests required authentication.'
}
interactive=0
if [[ $# == 0 && -n $payload ]]; then set -- --interactive; fi
report_upgrade=
case ${1:-} in
  --exposure|--dashboard|--traffic-history|--app-usage|--security-timeline|--device-details|--topology|--mobile|--diagnostics|--performance|--operations|--updates|--admins) report_upgrade=$1 ;;
esac
zeek_interface=
if [[ ${1:-} == --lans || ${1:-} == --segments || ${1:-} == --multi-wan || ${1:-} == --policy-routing || ${1:-} == --addressing || ${1:-} == --nat || ${1:-} == --ipv6 || ${1:-} == --local-dns || ${1:-} == --wg-server || ${1:-} == --wg-client || ${1:-} == --openvpn || ${1:-} == --vpn-routing || ${1:-} == --vpn-kill-switch || ${1:-} == --site-to-site || ${1:-} == --dashboard || -n $report_upgrade ]]; then shift; set -- --vlans "$@"; fi
case ${1:-} in
  --bundle|--check|--check-dashboard|--preflight|--hardware|--soak|--upstream-review|--make-update)
    work=$(mktemp -d "${TMPDIR:-/tmp}/firewalla.XXXXXXXX")
    sources "$work/app"
    if [[ $1 == --check-dashboard ]]; then
      [[ $# == 1 ]] || die 'Usage: --check-dashboard'
      check_dashboard "$work/app/api/public/dashboard"
      exit 0
    fi
    if [[ $1 == --make-update ]]; then
      shift
      python3 -IB "$work/app/standalone/updates.py" publish "$@"
      exit 0
    fi
    if [[ $1 == --upstream-review ]]; then
      [[ $# == 5 ]] || die 'Usage: --upstream-review firewalla|firerouter LOCAL_REPO BASE TIP'
      python3 -IB "$work/app/standalone/release.py" review "$2" "$3" "$4" "$5"
      exit 0
    fi
    if [[ $1 == --hardware || $1 == --soak ]]; then
      python3 -IB "$work/app/standalone/preflight.py" "$@"
      exit 0
    fi
    if [[ $1 == --preflight ]]; then
      python3 -IB "$work/app/standalone/preflight.py"
      exit 0
    fi
    if [[ $1 == --check ]]; then echo "Both standalone profiles and dashboard staged successfully."; exit 0; fi
    [[ -z $payload ]] || die 'Already bundled'
    out="$base/../.standalone/install-firewalla-ubuntu.sh"
    mkdir -p "$(dirname "$out")"
    # Keep macOS extended attributes out of the Linux payload.
    COPYFILE_DISABLE=1 tar --format=ustar -czf "$work/app.tar.gz" -C "$work/app" .
    sed "s/^payload=''.*/payload='$(digest "$work/app.tar.gz")'/" "$self" > "$work/installer"
    echo '# FIREWALLA_PAYLOAD' >> "$work/installer"
    openssl base64 -in "$work/app.tar.gz" >> "$work/installer"
    install -m 755 "$work/installer" "$out"
    echo "$out"
    exit 0 ;;
  --backup)
    [[ $# -le 2 ]] || die 'Usage: --backup [new-file.fwb]'
    # Keep scripts/fire-backup's timestamped naming convention.
    set -- --backup "${2:-firebackup$(date '+%Y_%m_%d__%H_%M_%S').fwb}" ;;
  --network-preview|--restore-network|--restore-services)
    [[ ( $# == 2 || $# == 3 ) && -n $2 ]] || die 'Specify backup.fwb [oldSpare=newSpare,...]' ;;
  --restore|--recovery-check|--verify-backup)
    [[ $# == 2 && -n $2 ]] || die 'Specify one .fwb backup' ;;
  --family)
    [[ $# == 1 ]] || die 'Usage: --family'
    if systemctl is-active --quiet firewalla-dns-native.service && systemctl is-enabled --quiet firewalla-dns-native.service; then
      bash "$self" --adblock-ui
      systemctl start firewalla-dns-native.service
      [[ -f /run/firewalla-dns-policy/native ]] || die 'Native DNS unavailable'
    else
      bash "$self" --native-dns
    fi
    systemctl start --no-block firewalla-family.service
    echo 'Family controls ready. Bypass protection follows adult filtering and SafeSearch.'
    exit 0 ;;
  --doh)
    [[ $# == 1 ]] || die 'Usage: --doh'
    bash "$self" --adblock-ui ;;
  --native-dns|--stock-dns)
    [[ $# == 1 ]] || die 'Expected one DNS option'
    if [[ $1 == --native-dns ]]; then bash "$self" --adblock-ui; fi ;;
  --adblock-ui)
    [[ $# == 1 ]] || die 'Usage: --adblock-ui'
    bash "$self" --dns-policy
    exec bash "$self" --device-controls ;;
  --dns-policy) [[ $# == 1 ]] || die 'Usage: --dns-policy' ;;
  --adblock)
    [[ $# == 1 || ( $# == 2 && $2 == local ) ]] || die 'Usage: --adblock [local]' ;;
  --queue-update) [[ $# == 3 && $3 =~ ^[a-fA-F0-9]{64}$ ]] || die 'Usage: --queue-update FILE SHA256' ;;
  --audit|--reboot-baseline|--reboot-check|--rollback-check|--release-check|--security|--watchdog|--vlans|--storage|--rollback|--apply-update) [[ $# == 1 ]] || die "Usage: $1" ;;
  --interactive)
    [[ -n $payload && $# -le 2 ]] || die 'Use the bundled installer with --interactive and optional "$SSH_CONNECTION"'
    interactive=1 ;;
  --foundation|--firerouter|--devices|--flows) [[ $# == 1 ]] || die 'Usage: --foundation, --firerouter, --devices or --flows' ;;
  --web-ui)
    [[ $# == 1 ]] || die "Usage: --web-ui"
    bash "$self" --device-controls
    exec bash "$self" --lan-web ;;
  --lan-web) [[ $# == 1 ]] || die "Usage: --lan-web" ;;
  --policies) [[ $# == 1 ]] || die "Usage: --policies"; policies=1; set -- --device-controls ;;
  --intrusion) [[ $# == 1 ]] || die "Usage: --intrusion"; intrusion=1; set -- --device-controls ;;
  --protect) [[ $# == 1 ]] || die "Usage: --protect"; protect=1; set -- --device-controls ;;
  --identify) [[ $# == 1 ]] || die "Usage: --identify"; identify=1; set -- --device-controls ;;
  --quotas) [[ $# == 1 ]] || die "Usage: --quotas"; quotas=1; set -- --device-controls ;;
  --geo-blocking) [[ $# == 1 ]] || die "Usage: --geo-blocking"; geo_blocking=1; set -- --device-controls ;;
  --blocked-traffic) [[ $# == 1 ]] || die "Usage: --blocked-traffic"; blocked_traffic=1; set -- --device-controls ;;
  --geoip) [[ $# == 1 ]] || die "Usage: --geoip"; geoip=1; set -- --device-controls ;;
  --rule-stats) [[ $# == 1 ]] || die "Usage: --rule-stats"; rule_stats=1; set -- --device-controls ;;
  --regions) [[ $# == 1 ]] || die "Usage: --regions"; regions=1; set -- --device-controls ;;
  --alerts) [[ $# == 1 ]] || die "Usage: --alerts"; set -- --device-controls ;;
  --qos) [[ $# == 1 ]] || die "Usage: --qos"; check_qos=1; set -- --device-controls ;;
  --suricata-rules) [[ $# == 2 && -f $2 && ! -L $2 ]] || die 'Usage: --suricata-rules LOCAL_FILE' ;;
  --pppoe-credentials)
    [[ $EUID == 0 && $# == 1 && -t 0 && -d /etc/firewalla ]] || die 'Use sudo on an installed router terminal'
    set +x
    umask 077
    read -r -p 'ISP username: ' isp_user
    IFS= read -rs -p 'ISP password: ' isp_pass
    echo
    [[ -n $isp_user && -n $isp_pass ]] || die 'Credentials required'
    tmpcred=$(mktemp /etc/firewalla/.pppoe.XXXXXXXX)
    printf '%s\n%s\n' "$isp_user" "$isp_pass" >"$tmpcred"
    mv -fT "$tmpcred" /etc/firewalla/pppoe.credentials
    echo 'Saved. Apply PPPoE WAN under Network > LAN services.'
    exit 0 ;;
  --management-https) [[ $# == 2 ]] || die 'Usage: --management-https LAN_CIDR' ;;
  --management-recover) [[ $# == 1 ]] || die 'Usage: --management-recover' ;;
  --phase16) [[ $# == 1 ]] || die 'Usage: --phase16'; phase16=1; phase15=1; phase14=1; phase13=1; set -- --device-controls ;;
  --phase15) [[ $# == 1 ]] || die 'Usage: --phase15'; phase15=1; phase14=1; phase13=1; set -- --device-controls ;;
  --phase14) [[ $# == 1 ]] || die 'Usage: --phase14'; phase14=1; phase13=1; set -- --device-controls ;;
  --phase13) [[ $# == 1 ]] || die 'Usage: --phase13'; phase13=1; set -- --device-controls ;;
  --rules|--apps) [[ $# == 1 ]] || die "Usage: $1"; destination_rules=1; set -- --device-controls ;;
  --groups|--schedules) [[ $# == 1 ]] || die "Usage: $1"; set -- --device-controls ;;
  --device-controls) [[ $# == 1 ]] || die "Usage: --device-controls" ;;
  --harden|--confirm-hardening)
    [[ $# == 2 && -n $2 ]] || die 'Pass "$SSH_CONNECTION" from a WAN IPv4 SSH session' ;;
  --zeek)
    [[ $# == 2 && -n $2 ]] || die 'Usage: --zeek auto|INTERFACE'
    zeek_interface=$2 ;;
  --reset-owner) [[ $# == 1 ]] || die 'Usage: --reset-owner' ;;
  --observe) [[ $# == 1 ]] || die 'Usage: --observe'; shift ;;
  '') ;;
  *) die 'Usage: install-ubuntu.sh [--interactive|--observe|--reboot-baseline|--reboot-check|--rollback-check|--admins|--reset-owner|--updates|--make-update SEQUENCE FILE [SIGNING_KEY]|--queue-update FILE SHA256|--apply-update|--rollback|--audit|--release-check|--upstream-review PROJECT REPO BASE TIP|--security|--watchdog|--operations|--performance|--diagnostics|--mobile|--topology|--device-details|--security-timeline|--app-usage|--traffic-history|--management-https LAN_CIDR|--management-recover|--phase16|--phase15|--phase14|--phase13|--suricata-rules LOCAL_FILE|--exposure|--dashboard|--site-to-site|--vpn-kill-switch|--vpn-routing|--openvpn|--wg-server|--wg-client|--local-dns|--ipv6|--nat|--addressing|--policy-routing|--multi-wan|--segments|--lans|--vlans|--storage|--backup [FILE]|--verify-backup FILE|--recovery-check FILE|--restore FILE|--preflight|--hardware|--soak MINUTES|--check|--check-dashboard|--bundle|--foundation|--firerouter|--devices|--flows|--adblock|--dns-policy|--adblock-ui|--family|--doh|--native-dns|--stock-dns|--web-ui|--lan-web|--policies|--intrusion|--protect|--identify|--quotas|--geo-blocking|--blocked-traffic|--geoip|--rule-stats|--regions|--alerts|--qos|--apps|--rules|--groups|--schedules|--device-controls|--zeek auto|INTERFACE|--harden "$SSH_CONNECTION"|--confirm-hardening "$SSH_CONNECTION"]' ;;
esac

[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || die 'Ubuntu amd64 required'
source /etc/os-release
case "$ID:${VERSION_ID:-}" in
  ubuntu:22.04|ubuntu:24.04|ubuntu:26.04|ubuntu:26.10) ;;
  *) die 'Target Ubuntu Server 22.04, 24.04, 26.04 or 26.10' ;;
esac
[[ -d /run/systemd/system && $EUID == 0 ]] || die 'Run with sudo on a systemd host'
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset NODE_OPTIONS NODE_PATH
umask 022
app=/opt/firewalla
units=/etc/systemd/system
services=(firewalla@router.service firewalla@main.service firewalla@api.service)
monitorConf=firewalla@monitor.service.d/quality.conf
speedConf=firewalla@speed.service.d/speed.conf
files=("$speedConf" "$monitorConf" firewalla@.service firewalla-zeek.service firewalla-network.service firewalla@api.service.d/credentials.conf)
exec 9>/run/firewalla-install.lock
flock -n 9 || die 'Another installer is running'
[[ ! -e /var/lib/firewalla-updates/private/pending.json ]] || die 'Recover the interrupted worker update first'
if [[ ${1:-} == --management-https || ${1:-} == --management-recover ]]; then
  [[ -f $app/.firewalla-managed && -f $app/standalone/management.js ]] || die 'Install --phase16 first'
  export NODE_PATH="$app/firerouter/node_modules"
  exec flock -w 10 /run/firewalla-policy.lock "$app/bin/node" --no-addons "$app/standalone/management.js" "$@"
fi
if [[ ${1:-} == --suricata-rules ]]; then
  [[ -f $app/.firewalla-managed && -f $app/standalone/insights.js ]] || die 'Install Phase 13 first'
  [[ -s $2 && $(stat -c %s "$2") -le 8388608 ]] || die 'Select a local rules file up to 8 MiB'
  systemctl is-active --quiet firewalla-network || die 'Start the router first'
  systemctl is-active --quiet suricata && die 'A distribution Suricata service is already active'
  lan=$("$app/bin/node" --no-addons -p 'require("/opt/firewalla/firerouter/core/ubuntu").render(require("/etc/firewalla/network.json")).lan')
  [[ $lan =~ ^[a-zA-Z][a-zA-Z0-9_-]{0,14}$ ]] || die 'Invalid LAN'
  getent group firewalla-flows >/dev/null || die 'Install Zeek first'
  if ! command -v suricata >/dev/null; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update
    # Never let the package start an additional default capture.
    systemctl mask suricata.service
    apt-get install -y --no-install-recommends suricata logrotate
  fi
  bin=$(command -v suricata)
  root=/etc/openwalla-suricata
  install -d -m 0750 -g firewalla-flows "$root"
  work=$(mktemp -d /run/firewalla.XXXXXXXX)
  install -m 0640 -g firewalla-flows -- "$2" "$work/local.rules"
  grep -Eq '^[[:space:]]*alert[[:space:]]' "$work/local.rules" || die 'Expected local alert signatures'
  if grep -Ev '^[[:space:]]*(#.*|alert[[:space:]].*|)$' "$work/local.rules" >/dev/null; then die 'Only single-line alert rules and comments are supported'; fi
  # Validate locally with an exclusive signature file. Drop privileges and
  # isolate the test from the network before parsing administrator rules.
  chgrp firewalla-flows "$work"
  chmod 0750 "$work"
  install -d -m 0700 -o nobody "$work/log"
  unshare --net setpriv --reuid=nobody --regid=firewalla-flows --clear-groups --no-new-privs \
    "$bin" -T --init-errors-fatal -c /etc/suricata/suricata.yaml -S "$work/local.rules" -l "$work/log"
  # DynamicUser LogsDirectory lives under /var/log/private and would be
  # invisible to FireApi, even when both processes share the flows group.
  if ! id openwalla-ids >/dev/null 2>&1; then
    useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin --gid firewalla-flows openwalla-ids
  fi
  [[ $(id -u openwalla-ids) != 0 && $(id -gn openwalla-ids) == firewalla-flows ]] || die 'Unexpected Suricata service account'
  cat >"$units/openwalla-suricata.service" <<UNIT
[Unit]
Description=Openwalla passive local signature alerts
After=firewalla-network.service
PartOf=firewalla-network.service
Requires=firewalla-network.service
[Service]
User=openwalla-ids
Group=firewalla-flows
LogsDirectory=openwalla-suricata
LogsDirectoryMode=0750
UMask=0027
ExecStart=$bin --runmode single --init-errors-fatal -c /etc/suricata/suricata.yaml -S $root/local.rules -l /var/log/openwalla-suricata -i $lan
AmbientCapabilities=CAP_NET_RAW
CapabilityBoundingSet=CAP_NET_RAW
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_PACKET AF_NETLINK AF_UNIX
IPAddressDeny=any
MemoryMax=1G
CPUQuota=100%
Restart=on-failure
RestartSec=20
[Install]
WantedBy=multi-user.target
UNIT
  cat >/etc/logrotate.d/openwalla-suricata <<'ROTATE'
/var/log/openwalla-suricata/*.log /var/log/openwalla-suricata/*.json {
  daily
  maxsize 32M
  rotate 2
  missingok
  notifempty
  copytruncate
  su root firewalla-flows
}
ROTATE
  systemctl daemon-reload
  if [[ -f $root/local.rules ]]; then cp -p "$root/local.rules" "$root/previous.rules"; fi
  install -m 0640 -g firewalla-flows "$work/local.rules" "$root/local.new"
  mv -f "$root/local.new" "$root/local.rules"
  if systemctl is-active --quiet openwalla-suricata; then
    systemctl restart openwalla-suricata
    echo 'Updated local signatures. Check Security timeline and service health.'
  else
    echo 'Local signatures validated. Capture is off. Test resource use alongside Zeek before enabling at boot.'
  fi
  exit 0
fi
if [[ ${1:-} == --reset-owner ]]; then
  [[ -t 0 && -t 1 && -f $app/.firewalla-managed && ! -L $app && -f /etc/firewalla/admin.sha256 ]] || die 'Use a trusted interactive terminal on a managed router'
  grep -q 'scrypt-v1' "$app/api/local-server.js" && grep -q 'scrypt-v1' "$app/standalone/security.js" || die 'Run --admins first to install password support.'
  read -r -p 'Replace owner login and revoke ALL named accounts and sessions? Type RESET to proceed. ' answer
  [[ $answer == RESET ]] || die 'Cancelled'
  work=$(mktemp -d /etc/firewalla/.owner.XXXXXXXX)
  sources "$work/app"
  python3 -IB "$work/app/standalone/wizard.py" --reset-owner "$work/admin.sha256"
  flock -w 10 /run/firewalla-policy.lock mv -T "$work/admin.sha256" /etc/firewalla/admin.sha256
  systemctl restart firewalla@api
  echo 'Owner password replaced. Sign in with the new password.'
  exit 0
fi
if [[ ${1:-} == --queue-update || ${1:-} == --apply-update || ${1:-} == --rollback ]]; then
  [[ -f $app/.firewalla-managed && ! -L $app && -f $app/standalone/updates.py && -f /var/lib/firewalla-updates/status.json ]] || die 'Install --updates first'
  if [[ $1 == --queue-update ]]; then
    python3 -IB "$app/standalone/updates.py" queue "$2" "$3"
  else
    action=apply
    if [[ $1 == --rollback ]]; then action=rollback; fi
    flock -u 9
    systemctl start "firewalla-update@$action.service"
  fi
  exit 0
fi
guard=firewalla-hardening.service
dnsPolicy=firewalla-dns-policy.service
dnsPlain=firewalla-dns-plain.service
if [[ ${1:-} == --watchdog ]]; then
  [[ -f $app/.firewalla-managed && ! -L $app && ! -L $app/standalone && -f /etc/firewalla/confirmed &&
     ! -e /etc/firewalla/safeguard-checkpoint ]] || die 'Finish router setup first'
  work=$(mktemp -d /run/firewalla.XXXXXXXX)
  sources "$work/app"
  cd "$app"
  "$app/bin/node" --no-addons -e 'require("./standalone/runtime"); require("./standalone/zeek/capture")'
  "$app/bin/node" --no-addons --check "$work/app/standalone/watchdog.js"
  timer=firewalla-watchdog.timer
  for f in firewalla-watchdog.{timer,service}; do
    if [[ -e $units/$f || -L $units/$f ]]; then
      [[ ! -L $units/$f ]] && cmp -s "$units/$f" "$work/app/standalone/$f" || die "Unexpected $f"
    fi
  done
  for f in watchdog.js firewalla-watchdog.{timer,service}; do
    [[ ! -L $app/standalone/$f ]] || die "Unexpected link at $f"
    install -m 0644 "$work/app/standalone/$f" "$app/standalone/$f"
  done
  install -m 0644 "$app/standalone/"firewalla-watchdog.{timer,service} "$units/"
  systemctl daemon-reload
  systemctl enable --now "$timer"
  systemctl is-active --quiet "$timer"
  flock -u 9
  systemctl start firewalla-watchdog.service
  [[ -s /run/firewalla-watchdog/status.json ]] || die 'Check journalctl -u firewalla-watchdog.service'
  echo 'Watchdog enabled. First check complete. Routing unchanged.'
  exit 0
fi
if [[ ${1:-} == --reboot-baseline || ${1:-} == --reboot-check || ${1:-} == --rollback-check ]]; then
  [[ -n $payload && -f $app/.firewalla-managed && ! -L $app && ! -e /etc/firewalla/safeguard-checkpoint ]] ||
    die 'Use the bundled installer after setup or recovery finishes'
  work=$(mktemp -d /run/firewalla.XXXXXXXX)
  sources "$work/app"
  probe=$work/app/standalone/preflight.py
  if [[ $1 == --rollback-check ]]; then
    python3 -IB "$probe" "$1" "$self"
    echo 'Interrupted trial reverted. Verify a fresh SSH login and upstream connectivity.'
    exit 0
  fi
  if [[ $1 == --reboot-check ]]; then
    kind=$(python3 -IB "$probe" "$1" "$self")
    if [[ $kind != managed ]]; then
      python3 -IB "$work/app/standalone/release.py" compare
      systemctl is-enabled --quiet firewalla-recover.service || die 'Setup recovery disabled'
    fi
  fi
  check_dashboard "$work/app/api/public/dashboard"
  bash "$work/app/standalone/audit.sh" installed
  if [[ $1 == --reboot-baseline ]]; then
    python3 -IB "$probe" --record-boot "$self" managed /etc/firewalla/network.json
    echo 'Existing router baseline saved. After a planned reboot run --reboot-check with this installer.'
  else
    echo "Router reboot checks passed ($kind). Verify client DHCP, DNS, internet and administrator sign-in separately."
  fi
  exit 0
fi
if [[ ${1:-} == --audit || ${1:-} == --release-check || ${1:-} == --security ]]; then
  work=$(mktemp -d /run/firewalla.XXXXXXXX)
  sources "$work/app"
  if [[ $1 == --release-check ]]; then
    [[ -f $app/.firewalla-managed && ! -L $app && ! -e /etc/firewalla/safeguard-checkpoint ]] || die 'Finish managed installation first'
    python3 -IB "$work/app/standalone/preflight.py" --hardware
    python3 -IB "$work/app/standalone/release.py" compare
    check_dashboard "$work/app/api/public/dashboard"
  fi
  mode=installed
  if [[ $1 == --security ]]; then mode=security; fi
  bash "$work/app/standalone/audit.sh" "$mode"
  if [[ $1 == --release-check ]]; then
    echo 'Local candidate checks passed. Hardware, extended soak and recovery sign-off are separate.'
  fi
  exit 0
fi
if [[ ${1:-} == --network-preview || ${1:-} == --restore-network || ${1:-} == --restore-services || ${1:-} == --backup || ${1:-} == --verify-backup || ${1:-} == --recovery-check || ${1:-} == --restore ]]; then
  [[ -f $app/.firewalla-managed && ! -L $app && ! -e /etc/firewalla/safeguard-checkpoint ]] || die 'Finish router setup first'
  set +x
  umask 077
  work=$(mktemp -d /run/firewalla.XXXXXXXX)
  sources "$work/app"
  export FIREWALLA_STANDALONE=1
  export NODE_PATH="$app/.standalone/$(cat "$app/scripts/NODE_MODULES_REVISION.gold")/node_modules:$app/firerouter/node_modules"
  if [[ ( $1 == --restore || $1 == --recovery-check ) && ! -f $app/standalone/qos.js ]]; then
    die 'Update device controls first so the installed policy engine can load restored queue settings at boot'
  fi
  IFS= read -rs -p 'Backup passphrase (at least 12 characters): ' secret </dev/tty
  echo
  if [[ $1 == --backup ]]; then
    IFS= read -rs -p 'Repeat passphrase: ' again </dev/tty
    echo
    [[ $again == "$secret" ]] || die 'Passphrases do not match'
    unset again
  fi
  if [[ $1 != --verify-backup ]]; then
    systemctl is-active --quiet firewalla-network || die 'Start the confirmed router first'
    systemctl is-active --quiet firewalla-hardening || die 'Activate firewall protection first'
  fi
  printf %s "$secret" | "$app/bin/node" --no-addons "$work/app/standalone/backup.js" "$1" "$2" "${3:-}"
  exit 0
fi
if [[ ${1:-} == --doh ]]; then
  [[ -f $app/.firewalla-managed && ! -L $app && ! -e /etc/firewalla/safeguard-checkpoint ]] || die 'Finish router setup first'
  bash "$app/standalone/install-doh.sh"
  exit 0
fi
if [[ ${1:-} == --native-dns || ${1:-} == --stock-dns ]]; then
  [[ ! -L $app && -f $app/.firewalla-managed && ! -e /etc/firewalla/safeguard-checkpoint ]] ||
    die 'Finish managed router setup first'
  if [[ $1 == --stock-dns && -f /etc/firewalla/adblock/devices.json && -f $app/standalone/family.js ]]; then
    "$app/bin/node" --no-addons -e '
      const f=require(process.argv[1]),s=require("/etc/firewalla/adblock/devices.json");
      process.exitCode=f.types.some(type=>f.needed(s[type])) ? 1 : 0;
    ' "$app/standalone/family.js" || die 'Turn off all Family protections before disabling native DNS'
  fi
  native=firewalla-dns-native.service
  marker=/run/firewalla-dns-policy/native
  if [[ -e $units/$native || -L $units/$native ]]; then
    [[ ! -L $units/$native ]] && cmp -s "$units/$native" "$app/standalone/$native" || die 'Unexpected native DNS unit'
    systemctl disable --now "$native"
  fi
  [[ ! -e $marker ]] || die 'DNS fallback failed. Check the DNS policy journal.'
  if [[ $1 == --stock-dns ]]; then echo 'Native DNS disabled.'; exit 0; fi
  systemctl is-active --quiet "$dnsPolicy" || die 'Reboot to activate DNS policy, then repeat --native-dns'
  [[ -z $(ss -H -lntu 'sport = :1054') ]] || die 'DNS port 1054 already in use'
  bash "$app/standalone/native-build.sh"
  install -m 0644 "$app/standalone/$native" "$units/$native"
  systemctl daemon-reload
  # Inactive units can be unloaded after daemon-reload. Only reset a failure.
  if systemctl is-failed --quiet "$native"; then
    systemctl reset-failed "$native"
  fi
  if systemctl start "$native" && [[ -f $marker ]] && systemctl enable "$native"; then
    echo 'Native DNS verified. Manage filtering in Ad Block.'
    exit 0
  fi
  systemctl disable --now "$native"
  die 'Native DNS failed. Check journalctl -u firewalla-dns-native'
fi
check_dns_policy() {
  local src=$1 f
  for f in "$dnsPolicy" "$dnsPlain"; do
    if [[ -e $units/$f || -L $units/$f ]]; then
      [[ ! -L $units/$f ]] && cmp -s "$units/$f" "$src/standalone/$f" || die "Unexpected unit $f"
    fi
  done
  if ! systemctl is-active --quiet "$dnsPlain"; then
    [[ -z $(ss -H -lntu 'sport = :1053') ]] || die 'DNS port 1053 already in use'
  fi
  NODE_PATH="$app/firerouter/node_modules" unshare --net "$app/bin/node" --no-addons "$src/standalone/dns-policy.js" selftest
}
activate_dns_policy() {
  if ! systemctl is-active --quiet firewalla-network.service ||
     ! systemctl is-active --quiet firewalla-hardening.service ||
     ! "$app/bin/node" --no-addons -e 'process.exit(require(process.argv[1]).resolverPID()?0:1)' "$app/standalone/adblock.js"; then
    echo 'DNS policy installed. It activates on the next confirmed, hardened router startup.'
    return
  fi
  if systemctl restart "$dnsPolicy" && systemctl start "$dnsPlain"; then
    for _ in {1..12}; do
      if systemctl is-active --quiet "$dnsPolicy" && systemctl is-active --quiet "$dnsPlain" &&
         "$app/bin/node" --no-addons "$app/standalone/dns-policy.js" probe 2>/dev/null; then
        echo 'LAN DNS redirection and device controls ready.'
        return
      fi
      sleep 1
    done
  fi
  systemctl disable --now "$dnsPolicy"
  die 'DNS policy failed and was disabled. Check the DNS policy and plain resolver journals.'
}
install_adblock() {
  local dir=/etc/firewalla/adblock drop=firewalla-network.service.d/adblock.conf f
  local timer=firewalla-adblock.timer svc=firewalla-adblock.service
  for f in "$drop" "$timer" "$svc" firewalla-family.service firewalla-family.timer; do
    if [[ -e $units/$f || -L $units/$f ]]; then
      [[ ! -L $units/$f ]] && cmp -s "$units/$f" "$app/standalone/${f##*/}" || die "Unexpected unit $f"
    fi
  done
  [[ ! -L $dir ]] || die 'Unexpected ad block directory'
  install -d -m 0755 "$dir"
  [[ ! -L $dir/subscriptions.json ]] || die 'Unexpected subscription cache link'
  for f in servers block.txt allow.txt; do
    [[ ! -L $dir/$f ]] || die "Unexpected link at $dir/$f"
    if [[ ! -e $dir/$f ]]; then
      if [[ $f == servers ]]; then printf '# off\n' > "$dir/$f"
      else install -m 0600 /dev/null "$dir/$f"; fi
    fi
  done
  chmod 0644 "$dir/servers"
  dnsmasq --test --conf-file="$dir/servers"
  dnsmasq --test --conf-file=/dev/null --servers-file="$dir/servers"
  install -m 0644 "$app/standalone/$dnsPolicy" "$app/standalone/$dnsPlain" "$units/"
  install -m 0644 "$app/standalone/"firewalla-family.{service,timer} "$units/"
  install -m 0644 "$app/standalone/$timer" "$app/standalone/$svc" "$units/"
  install -D -m 0644 "$app/standalone/adblock.conf" "$units/$drop"
  systemctl daemon-reload
  systemctl enable "$dnsPolicy"
  systemctl enable --now "$timer" firewalla-family.timer
}
if [[ ${1:-} == --adblock || ${1:-} == --dns-policy ]]; then
  [[ ! -L $app && -f $app/.firewalla-managed && ! -e /etc/firewalla/safeguard-checkpoint ]] ||
    die 'Finish managed router setup first'
  work=$(mktemp -d /opt/.firewalla-adblock.XXXXXXXX)
  sources "$work/app"
  cmp -s "$work/app/standalone/firewalla-network.service" "$units/firewalla-network.service" ||
    die 'Unexpected network service. No changes applied.'
  check_dns_policy "$work/app"
  for f in net2/{Iptables,isMacAddress}.js standalone/quarantine.js firerouter/core/ubuntu.js; do
    cmp -s "$app/$f" "$work/app/$f" || die "Incompatible installation at $f"
  done
  for f in "${adModules[@]}"; do
    [[ ! -L $app/$f && $(realpath -m "$app/$f") == "$app/$f" ]] || die "Unexpected link at $f"
    if [[ $f == *.js ]]; then "$app/bin/node" --check "$work/app/$f"; fi
  done
  for f in "${adModules[@]}"; do
    mode=0644
    if [[ $f == *.sh ]]; then mode=0755; fi
    if [[ $f == extension/dnscrypt/* ]]; then install -d -m 0755 "$app/extension/dnscrypt"; fi
    install -D -m "$mode" "$work/app/$f" "$work/new/$f"
    mv -f "$work/new/$f" "$app/$f"
  done
  install_adblock
  if [[ $1 == --adblock ]]; then "$app/standalone/adblock.sh" "${2:-enable}"; fi
  activate_dns_policy
  "$app/standalone/adblock.sh" status
  exit 0
fi
wg_selftest() {
  # Match the two service namespaces. Never mount over the host's configuration.
  [[ -d /etc/wireguard && ! -L /etc/wireguard ]] || die 'Expected /etc/wireguard from wireguard-tools'
  unshare --net --mount --propagation private bash -ec '
    mount -t tmpfs -o mode=0700,nosuid,nodev,noexec tmpfs /etc/wireguard
    exec "$1" --no-addons "$2" selftest
  ' wg-check "$1" "$2"
}
check_vlan_unit() {
  local wg_unit target
  printf '%s\n' '[Service]' 'TemporaryFileSystem=/etc/wireguard:rw,mode=0700,nosuid,nodev,noexec' > "$work/wg-private.conf"
  for wg_unit in firewalla-device@.service firewalla-network.service; do
    target="$units/$wg_unit.d/firewalla-wg-private.conf"
    [[ ! -L $units/$wg_unit.d && ! -L $target ]] || die "Unexpected link at $target"
    if [[ -e $target ]]; then
      cmp -s "$work/wg-private.conf" "$target" || die "Unexpected existing $target"
    else
      touch "$work/new-$wg_unit-wg"
    fi
  done
  if [[ -e $units/firewalla-openvpn@.service || -L $units/firewalla-openvpn@.service ]]; then
    [[ ! -L $units/firewalla-openvpn@.service ]] && cmp -s "$work/app/standalone/firewalla-openvpn@.service" "$units/firewalla-openvpn@.service" || die 'Unexpected OpenVPN unit'
  else
    touch "$work/new-openvpn-unit"
  fi
  if [[ -e $units/firewalla-ipv6.service || -L $units/firewalla-ipv6.service ]]; then
    [[ ! -L $units/firewalla-ipv6.service ]] && cmp -s "$work/app/standalone/firewalla-ipv6.service" "$units/firewalla-ipv6.service" || die 'Unexpected IPv6 unit'
  else
    touch "$work/new-ipv6-unit"
  fi
  local unit=firewalla-standby.service
  if [[ -e $units/$unit || -L $units/$unit ]]; then
    [[ ! -L $units/$unit ]] && cmp -s "$work/app/standalone/$unit" "$units/$unit" || die "Unexpected $unit"
  else
    touch "$work/new-standby-unit"
  fi
  unit=firewalla-vlan@.service
  if [[ -e $units/$unit || -L $units/$unit ]]; then
    [[ ! -L $units/$unit ]] && cmp -s "$work/app/standalone/$unit" "$units/$unit" || die "Unexpected $unit"
  else
    touch "$work/new-vlan-unit"
  fi
}
install_vlan_unit() {
  local wg_unit
  for wg_unit in firewalla-device@.service firewalla-network.service; do
    if [[ -f $work/new-$wg_unit-wg ]]; then
      install -D -m 0644 "$work/wg-private.conf" "$units/$wg_unit.d/firewalla-wg-private.conf"
      systemctl daemon-reload
    fi
  done
  if [[ -f $work/new-openvpn-unit ]]; then
    install -m 0644 "$work/app/standalone/firewalla-openvpn@.service" "$units/"
    systemctl daemon-reload
  fi
  if [[ -f $work/new-ipv6-unit ]]; then
    install -m 0644 "$work/app/standalone/firewalla-ipv6.service" "$units/"
    systemctl daemon-reload
  fi
  if [[ -f $work/new-standby-unit ]]; then
    install -m 0644 "$work/app/standalone/firewalla-standby.service" "$units/"
    systemctl daemon-reload
  fi
  if [[ -f $work/new-vlan-unit ]]; then
    install -m 0644 "$work/app/standalone/firewalla-vlan@.service" "$units/"
    systemctl daemon-reload
  fi
}
rollback_vlan_unit() {
  local wg_unit
  for wg_unit in firewalla-device@.service firewalla-network.service; do
    if [[ -f $work/new-$wg_unit-wg ]]; then
      rm -f "$units/$wg_unit.d/firewalla-wg-private.conf"
      systemctl daemon-reload
    fi
  done
  if [[ -f $work/new-openvpn-unit ]]; then
    rm -f "$units/firewalla-openvpn@.service"
    systemctl daemon-reload
  fi
  if [[ -f $work/new-ipv6-unit ]]; then
    rm -f "$units/firewalla-ipv6.service"
    systemctl daemon-reload
  fi
  if [[ -f $work/new-standby-unit ]]; then
    rm -f "$units/firewalla-standby.service"
    systemctl daemon-reload
  fi
  if [[ -f $work/new-vlan-unit ]]; then
    rm -f "$units/firewalla-vlan@.service"
    systemctl daemon-reload
  fi
}
if [[ ${1:-} == --vlans || ${1:-} == --storage || ${1:-} == --foundation || ${1:-} == --firerouter || ${1:-} == --devices || ${1:-} == --flows ]]; then
  [[ ! -L $app && -f $app/.firewalla-managed ]] || die 'Managed Firewalla installation required'
  [[ ! -e /etc/firewalla/safeguard-checkpoint ]] || die 'Finish router setup first'
  work=$(mktemp -d /opt/.firewalla-foundation.XXXXXXXX)
  sources "$work/app"
  export NODE_PATH="$app/firerouter/node_modules" FIREWALLA_STANDALONE=1
  if [[ $1 == --storage || $1 == --vlans ]]; then
    systemctl is-active --quiet firewalla@api || die 'Start FireApi first'
    [[ -f $app/standalone/diagnostics.js && -f $app/standalone/zeek/history.js ]] || die 'Install through Phase 6Z first'
    workers=(firewalla@api.service)
    capture=0
    panel=storageForm
    endpoint=v1/storage
    feature=Storage
    # A 10A host already has the router modules. Use the API-only update
    # transaction there. Older installations still get the cumulative upgrade.
    if [[ -n $report_upgrade ]] && grep -q 'id="dashboardResources"' "$app/api/public/dashboard/local.html"; then
      set -- --storage
    fi
    if [[ $1 == --vlans ]]; then
      for svc in firewalla-network firewalla-hardening firewalla-device.socket; do
        systemctl is-active --quiet "$svc" || die "Start $svc first"
      done
      [[ -f /etc/firewalla/confirmed && -f $units/firewalla-network.service.d/quarantine.conf ]] || die 'Confirm the router and install device controls first'
      modprobe 8021q || die 'Missing kernel 8021q support'
      unshare --net "$app/bin/node" --no-addons "$work/app/standalone/vlans.js" selftest
      workers=(firewalla@{router,main,api}.service)
      for svc in "${workers[@]}"; do systemctl is-active --quiet "$svc" || die "Start $svc first"; done
      check_vlan_unit
      unshare --net "$app/bin/node" --no-addons "$work/app/standalone/standby.js" selftest
      if systemctl is-active --quiet firewalla-standby.service; then workers+=(firewalla-standby.service); fi
      if systemctl is-active --quiet firewalla-ipv6.service; then workers+=(firewalla-ipv6.service); fi
      if [[ ! -x /usr/bin/wg || ! -x /usr/sbin/openvpn ]]; then
        export DEBIAN_FRONTEND=noninteractive
        apt-get update
        apt-get install -y --no-install-recommends wireguard-tools openvpn
      fi
      modprobe wireguard || die 'Missing kernel WireGuard support'
      wg_selftest "$app/bin/node" "$work/app/standalone/wireguard.js"
      modprobe tun || die 'Missing kernel TUN support'
      unshare --net "$app/bin/node" --no-addons "$work/app/standalone/openvpn.js" selftest
      panel=dashboardResources
      endpoint=v1/system/resources
      feature='Dashboard'
    fi
    case $report_upgrade in
      --traffic-history) panel=historyPanel; endpoint=v1/traffic/24/interface/lan0; feature='Traffic History' ;;
      --app-usage) panel=appUsage; endpoint=v1/app-usage/24/all; feature='Application Usage' ;;
      --exposure) panel=exposurePanel; endpoint=v1/exposure; feature='Inbound exposure under NAT' ;;
      --dashboard) panel=geoPicker; endpoint=dashboard/json/stats.json; feature='Dashboard' ;;
      --admins) panel=administrators; endpoint=v1/administrators; feature='Settings' ;;
      --updates) panel=softwareUpdates; endpoint=v1/system/updates; feature='Settings' ;;
      --operations) panel=operationsGuide; endpoint=v1/system/diagnostics; feature='Settings' ;;
      --performance) panel=historyPanel; endpoint=v1/traffic/24/interface/lan0; feature='Traffic History' ;;
      --diagnostics) panel=systemDiagnostics; endpoint=v1/system/diagnostics; feature='Diagnostics' ;;
      --mobile) panel=navSearch; endpoint=dashboard/json/stats.json; feature='Mobile dashboard' ;;
      --topology) panel=topologyPanel; endpoint=dashboard/json/stats.json; feature='Network Map' ;;
      --device-details) panel=deviceDetail; endpoint=v1/app-usage/24/all; feature='Device details' ;;
      --security-timeline) panel=securityTimeline; endpoint=v1/security-events; feature='Security Timeline' ;;
    esac
    changes=(alarm/ScheduleCore.js net2/DomainLookup.js standalone/services.js standalone/lan-time.js standalone/firewalla-extra@.service standalone/lan-mdns.js firerouter/plugins/mdns_reflector/default_avahi_daemon_config standalone/iptv.js standalone/guest.js extension/captiveportal/pages/layout.html extension/captiveportal/pages/login.html standalone/radius-local.js standalone/public-ip.js standalone/pppoe.js firerouter/etc/ppp.conf.template standalone/balance.js standalone/port-lan.js standalone/vlan-vpn.js standalone/path-audit.js standalone/network-recovery.js standalone/service-health.js standalone/service-upgrade.sh standalone/management.js standalone/budgets.js standalone/discovery.js standalone/insights.js standalone/exposure.js standalone/geo-inbound.js standalone/blocked.js sensor/aclRecord.js sensor/RuleStat.js standalone/rule-stats.js sensor/retentionCore.js standalone/alerts.js standalone/system-log.js standalone/apps.js standalone/app-domains.json standalone/custom-rules.js standalone/diagnostics.js standalone/zeek/history.js api/local-server.js api/public/dashboard/{js/local.js,local.html,css/local.css})
    if [[ $1 == --storage ]]; then changes+=(firerouter/core/ipv6.js firerouter/plugins/interface/sub_prefix.js); fi
    if [[ $1 == --storage && -f $app/standalone/ipv6.js ]]; then changes+=(standalone/ipv6.js); fi
    if [[ $report_upgrade == --admins || ( $report_upgrade == --dashboard && $1 == --storage ) ]]; then changes+=(standalone/security.js standalone/policies.js); fi
    if [[ $report_upgrade == --updates ]]; then
      changes+=(standalone/updates.py standalone/firewalla-update{.timer,@.service,-recover.service})
      if [[ $1 == --storage ]]; then changes+=(standalone/policies.js standalone/protect.js); fi
    fi
    if [[ $1 == --vlans ]]; then
      changes+=("${lanModules[@]}" firerouter/core/{standalone,ubuntu-network}.js firerouter/plugins/interface/vlan.js standalone/{doh,native-dns,dns-policy,vlans,policies,protect,sensors,security,qos}.js)
    fi
  else
    workers=(firewalla@{router,main,api,monitor,speed}.service)
    capture=0
    if systemctl is-active --quiet firewalla-zeek.service; then
      capture=1
      workers+=(firewalla-zeek.service)
    fi
    for svc in "${workers[@]}"; do systemctl is-active --quiet "$svc" || die "Start $svc first"; done
    for f in scripts/NODE_MODULES_REVISION.gold net2/networkInfo.js standalone/start.sh api/app-local.js standalone/lan.js \
        firerouter/{core/ubuntu-network.js,etc/dnsmasq.dns.conf.template,plugins/dhcp/render.js,plugins/nat/masquerade.js}; do
      cmp -s "$app/$f" "$work/app/$f" || die "Incompatible installation at $f"
    done
    # Never activate a different DHCP, DNS, Netplan or firewall plan during an upgrade.
    profile=/etc/firewalla/network.json
    if [[ ! -f $profile ]]; then
      if systemctl is-active --quiet firewalla-network; then die 'Active router profile missing'; fi
      profile="$work/app/firerouter/network/ubuntu.example.json"
    fi
    "$app/bin/node" --no-addons "$app/firerouter/core/ubuntu.js" "$profile" > "$work/current.json"
    "$app/bin/node" --no-addons "$work/app/firerouter/core/ubuntu.js" "$profile" > "$work/proposed.json"
    cmp -s "$work/current.json" "$work/proposed.json" || die 'Routing plan would change. No files updated.'
    if [[ $(redis-cli --raw exists host:active:mac) == 1 && $(redis-cli --raw get firewalla:standalone:host-index) != v1 ]]; then
      die 'Existing Firewalla host index. Use a dedicated Redis database. No files changed.'
    fi
    changes=(standalone/services.js standalone/lan-time.js standalone/firewalla-extra@.service standalone/lan-mdns.js firerouter/plugins/mdns_reflector/default_avahi_daemon_config standalone/iptv.js standalone/guest.js extension/captiveportal/pages/layout.html extension/captiveportal/pages/login.html standalone/radius-local.js standalone/public-ip.js standalone/pppoe.js firerouter/etc/ppp.conf.template standalone/balance.js standalone/port-lan.js standalone/vlan-vpn.js standalone/path-audit.js standalone/network-recovery.js standalone/service-health.js standalone/service-upgrade.sh standalone/management.js standalone/budgets.js standalone/discovery.js standalone/insights.js standalone/exposure.js standalone/geo-inbound.js standalone/blocked.js sensor/aclRecord.js sensor/RuleStat.js standalone/rule-stats.js "${lanModules[@]}" standalone/vlans.js firerouter/plugins/interface/vlan.js sensor/retentionCore.js standalone/apps.js standalone/app-domains.json "${flowModules[@]}" "${hostModules[@]}" platform/{PlatformLoader,UbuntuPlatform}.js firerouter/platform/PlatformLoader.js
      net2/{InterfaceView,SysManager,Firewalla}.js standalone/{runtime,system,bundle-integrity,check-runtime,sensors,main,monitor,speed}.js
      "${routerModules[@]}" standalone/diagnostics.js alarm/PolicyMatch.js standalone/intrusion.js standalone/protect.js standalone/public-address.js alarm/ActiveProtectCore.js standalone/quotas.js sensor/dataPlanCore.js alarm/AlarmCore.js standalone/alerts.js standalone/system-log.js api/local-server.js api/public/dashboard/{js/local.js,local.html,css/local.css})
  fi
  changes+=(vendor_lib/geoip-lite/countryRecord.js standalone/geo.js standalone/geoip-country.dat standalone/geoip-country6.dat standalone/geo-update.js standalone/GEOIP-LICENSE.md)
  # Diagnostics shares the watchdog unit list. Older installs may lack the module.
  [[ -f $app/standalone/watchdog.js ]] || changes+=(standalone/watchdog.js)
  for f in "${changes[@]}"; do
    [[ ! -L $app/$f && $(realpath -m "$app/$f") == "$app/$f" ]] || die "Unexpected symlink at $f"
    if [[ $f == *.js ]]; then "$app/bin/node" --check "$work/app/$f"; fi
    if [[ -e $app/$f ]]; then install -D -m 0644 "$app/$f" "$work/old/$f"; fi
  done
  unshare --net "$app/bin/node" --no-addons "$work/app/standalone/check-runtime.js"
  rollback_foundation() {
    trap - EXIT
    set +e
    rollback_vlan_unit
    for ((i=${#changes[@]}-1; i>=0; i--)); do
      f=${changes[i]}
      if [[ -f $work/old/$f ]]; then mv -f "$work/old/$f" "$app/$f"
      else rm -f "$app/$f"; fi
    done
    systemctl restart "${workers[@]}"
    cleanup
    die "${feature:-Foundation} upgrade failed. Check application service journals."
  }
  trap rollback_foundation EXIT
  install_vlan_unit
  for f in "${changes[@]}"; do
    install -D -m 0644 "$work/app/$f" "$work/new/$f"
    install -d -m 0755 "$app/${f%/*}"
    mv -f "$work/new/$f" "$app/$f"
  done
  since=$(date +%s%3N)
  systemctl restart "${workers[@]}"
  for ((attempt=0; attempt<20+capture*120; attempt++)); do
    if [[ $1 == --storage || $1 == --vlans ]]; then
      if systemctl is-active --quiet firewalla@api &&
        curl -q --noproxy '*' -fs --max-time 3 http://127.0.0.1:8838/dashboard/ 2>/dev/null | grep -F "id=\"$panel\"" >/dev/null &&
        [[ $(curl -q --noproxy '*' --max-time 3 -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:8838/$endpoint") == 401 ]]; then
        for svc in "${workers[@]}"; do systemctl is-active --quiet "$svc"; done
        if [[ $report_upgrade == --dashboard ]]; then
          curl -q --noproxy '*' -fsS --max-time 5 http://127.0.0.1:8838/dashboard/css/local.css |
            cmp -s - "$work/app/api/public/dashboard/css/local.css" ||
            die 'The running dashboard did not serve the bundled stylesheet.'
        fi
        if [[ $report_upgrade == --updates ]]; then install_updates; fi
        trap cleanup EXIT
        if [[ $report_upgrade == --mobile ]]; then
          echo "Mobile dashboard ready. Sign back in on your phone."
        else
          echo "$feature ready. Sign back in and open $feature."
        fi
        if [[ $1 == --vlans ]] && ! grep -q '^addn-hosts=/run/firewalla-network/local.hosts$' /run/firewalla-network/dnsmasq.conf; then
          echo 'Reboot once to attach local DNS records to all LAN listeners.'
        fi
        if [[ $1 == --vlans ]] && ! grep -q '^dhcp-hostsfile=' /run/firewalla-network/dnsmasq.conf; then
          echo 'Reboot once to activate DHCP reservations. Static routes are available now.'
        fi
        exit 0
      fi
      sleep 1
      continue
    fi
    if (( capture )) && ! "$app/bin/node" -e '
      const s=JSON.parse(require("fs").readFileSync("/run/firewalla-zeek/status.json","utf8"));
      process.exit(s.checkedAt>=Number(process.argv[1]) && s.state==="running" && !s.flowError ? 0 : 1)' "$since" 2>/dev/null; then
      sleep 1
      continue
    fi
    if curl -q --noproxy '*' -fs --max-time 3 http://127.0.0.1:8837/v1/config/wans >/dev/null &&
      curl -q --noproxy '*' -fs --max-time 3 http://127.0.0.1:8837/v1/config/lans >/dev/null &&
      redis-cli --raw get firewalla:standalone:network | "$app/bin/node" -e '
      const s=JSON.parse(require("fs").readFileSync(0,"utf8").trim() || "null");
      process.exit(s?.platform==="ubuntu" && s.hostRecords===true && s.observedAt>=Number(process.argv[1]) ? 0 : 1)' "$since" &&
      [[ $(curl -q --noproxy '*' --max-time 3 -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8838/v1/system/status) == 401 ]]; then
      for svc in "${workers[@]}"; do systemctl is-active --quiet "$svc"; done
      trap cleanup EXIT
      echo 'FireRouter, local device records and flow history ready. Sign back in. Routing and saved settings unchanged.'
      exit 0
    fi
    sleep 1
  done
  exit 1
fi
if [[ ${1:-} == --lan-web ]]; then
  [[ ! -L $app && -f $app/.firewalla-managed ]] || die 'Managed Firewalla installation required'
  for svc in "$guard" firewalla-network firewalla@api; do
    systemctl is-active --quiet "$svc" || die "Start and confirm $svc first"
  done
  work=$(mktemp -d /run/firewalla.XXXXXXXX)
  sources "$work/app"
  web=firewalla-lan-web.service
  wanweb=firewalla-wan-web.service
  webdir=/etc/firewalla/lan-web
  if [[ -e $units/$wanweb || -L $units/$wanweb ]]; then
    [[ ! -L $units/$wanweb && -f $webdir/wan-managed ]] && cmp -s "$units/$wanweb" "$webdir/wan-managed" || die "Unmanaged $wanweb"
  fi
  [[ ! -f /etc/systemd/system/firewalla-lan-web.service.d/management.conf ]] || die 'HTTPS active. Use --phase16 for upgrades or --management-recover before switching to HTTP.'
  helper="$app/standalone/lan-web.js"
  [[ ! -L $webdir && ! -L $helper && ! -L $units/$web ]] || die 'Unexpected LAN web symlink'
  if [[ -e $units/$web ]]; then
    [[ -f $webdir/managed ]] && cmp -s "$units/$web" "$webdir/managed" || die "Unmanaged $web"
  fi
  for f in firerouter/core/ubuntu.js scripts/NODE_MODULES_REVISION.gold; do
    cmp -s "$app/$f" "$work/app/$f" || die "Incompatible installation at $f"
  done
  export NODE_PATH="$app/firerouter/node_modules"
  profile=$("$app/bin/node" --no-addons "$work/app/standalone/lan-web.js" profile)
  read -r lan network gateway <<< "$profile"
  [[ $lan =~ ^[a-zA-Z][a-zA-Z0-9_-]{0,14}$ && $network =~ ^[0-9.]+/[0-9]+$ && $gateway =~ ^[0-9.]+$ ]] || die 'Invalid LAN profile'
  sed -e "s|@LAN@|$lan|g" -e "s|@NETWORK@|$network|g" -e "s|@GATEWAY@|$gateway|g" \
    "$work/app/standalone/$web" > "$work/$web"
  install -d -m 0755 "$webdir"
  if ! systemctl is-active --quiet "$web"; then
    [[ -z $(ss -H -ltn 'sport = :80') ]] || die 'TCP port 80 already in use. Existing listener left untouched.'
  fi
  if [[ -e $units/$wanweb ]]; then systemctl stop "$wanweb"; fi
  if [[ -e $units/$web ]]; then systemctl stop "$web"; fi
  install -m 0644 "$work/app/standalone/lan-web.js" "$helper"
  install -m 0644 "$work/$web" "$units/$web"
  install -m 0644 "$work/app/standalone/$wanweb" "$units/$wanweb"
  install -m 0600 "$work/app/standalone/$wanweb" "$webdir/wan-managed"
  install -m 0600 "$work/$web" "$webdir/managed"
  systemctl daemon-reload
  url="http://$gateway/dashboard/"
  if systemctl start "$web" &&
     curl -q --noproxy '*' --retry 5 --retry-connrefused --max-time 4 -fs "$url" >/dev/null &&
     [[ $(curl -q --noproxy '*' --max-time 4 -s -o /dev/null -w '%{http_code}' "http://$gateway/v1/system/status") == 401 ]]; then
    systemctl enable "$web" "$wanweb"
    if [[ -f /etc/firewalla/wan-web.enabled ]]; then
      systemctl start "$wanweb" && systemctl is-active --quiet "$wanweb" || die 'LAN ready. Saved WAN access failed to start. Check journalctl -u firewalla-wan-web.'
      echo 'Saved WAN dashboard access restored.'
    else
      echo 'WAN HTTP is off. To enable it open Network > WAN dashboard access.'
    fi
    echo "Dashboard ready at http://$gateway/ ($lan only). HTTP is unencrypted. Use a trusted LAN."
    exit 0
  fi
  systemctl disable --now "$web"
  die 'LAN HTTP failed. Loopback access remains available. Check journalctl -u firewalla-lan-web.'
fi
if [[ ${1:-} == --device-controls ]]; then
  [[ ! -L $app && -f $app/.firewalla-managed ]] || die 'Managed installation required'
  for svc in "$guard" firewalla-network firewalla@api; do
    systemctl is-active --quiet "$svc" || die "Start and confirm $svc first"
  done
  iptables -w 5 -S FIREWALLA_POLICY >/dev/null
  work=$(mktemp -d /run/firewalla.XXXXXXXX)
  sources "$work/app"
  for f in net2/Iptables.js alarm/PolicyCore.js net2/isMacAddress.js scripts/NODE_MODULES_REVISION.gold; do
    cmp -s "$app/$f" "$work/app/$f" || die "Incompatible installation at $f"
  done
  drop=firewalla@api.service.d/device.conf
  qdrop=firewalla-network.service.d/quarantine.conf
  for unit in firewalla-schedule.timer firewalla-schedule.service firewalla-geoip.timer firewalla-geoip.service firewalla-blocked.timer firewalla-blocked.service; do
    if [[ -e $units/$unit || -L $units/$unit ]]; then
      [[ ! -L $units/$unit && -f $units/$unit ]] || die "Unexpected unit $unit"
      if ! cmp -s "$units/$unit" "$work/app/standalone/$unit"; then
        # Upgrade only known schedulers and retain it for rollback.
        [[ $unit == firewalla-schedule.service && $(digest "$units/$unit") =~ ^(fb2037024972c702f8aac0adb4fad985a10c2b937dddda73cb2b5e9f69c45cbf|4a1deb9cceb045353c2fd201294bdde94480faa9cabe572b1a97236a77ee55e3|591b559b39eb947d139c563901e28296c853f9d5739866bd70cffaf6f0419766|6375a7701c1633219b40d166c24e30175dc0658c4bed978c095a3c1ddded86a7|37b0989d7c5f00db9306c46617227a94d294e4c982f002939e7ecd015d6e64d0|311aa926f7f19c8d8019cc73cfee70502fd9a231a1f5705b03b6125b30259d6d|1357868c2ac97cf9fb9b85e01b335ace10276361a4f5bd7cf53b199f136c6ad4|5971a5e6cefd62503ca360f40508faa14cefe6c00d03fd1f2e72a1793c0f0b11)$ ]] || die "Unexpected unit $unit"
        install -m 0644 "$units/$unit" "$work/old-$unit"
      fi
      touch "$work/existing-$unit"
    fi
  done
  for file in "$units/$qdrop" "$units/$drop" "$units/firewalla-device.socket" "$units/firewalla-device@.service"; do
    if [[ -e $file || -L $file ]]; then
      [[ ! -L $file ]] && cmp -s "$work/app/standalone/${file##*/}" "$file" || die "Unexpected existing $file"
    fi
  done
  export NODE_PATH="$app/firerouter/node_modules"
  ads=0
  capture=0
  adUnits=(firewalla-adblock-ui.socket firewalla-adblock-ui.service)
  if [[ -f $app/standalone/adblock-ui.js ]]; then
    ads=1
    for f in "${adUnits[@]}"; do
      if [[ -e $units/$f || -L $units/$f ]]; then
        [[ ! -L $units/$f ]] && cmp -s "$work/app/standalone/$f" "$units/$f" || die "Unexpected unit $f"
        touch "$work/existing-$f"
      fi
    done
  fi
  changes=(standalone/services.js standalone/lan-time.js standalone/firewalla-extra@.service standalone/lan-mdns.js firerouter/plugins/mdns_reflector/default_avahi_daemon_config standalone/iptv.js standalone/guest.js extension/captiveportal/pages/layout.html extension/captiveportal/pages/login.html standalone/radius-local.js standalone/public-ip.js standalone/pppoe.js firerouter/etc/ppp.conf.template standalone/balance.js standalone/port-lan.js standalone/vlan-vpn.js standalone/path-audit.js standalone/network-recovery.js standalone/service-health.js standalone/service-upgrade.sh standalone/management.js standalone/budgets.js standalone/discovery.js standalone/insights.js standalone/exposure.js standalone/geo-inbound.js standalone/blocked.js sensor/aclRecord.js sensor/RuleStat.js standalone/rule-stats.js "${lanModules[@]}" standalone/vlans.js firerouter/plugins/interface/vlan.js sensor/retentionCore.js standalone/identity.js sensor/detectionCore.js util/WlanVendorInfo.js firerouter/core/ubuntu-network.js standalone/security.js standalone/firewalla-schedule.service standalone/diagnostics.js alarm/PolicyMatch.js standalone/intrusion.js standalone/protect.js standalone/public-address.js alarm/ActiveProtectCore.js standalone/quotas.js sensor/dataPlanCore.js standalone/geo.js control/CountryCore.js vendor_lib/geoip-lite/countryRecord.js standalone/geoip-country.dat standalone/geoip-country6.dat standalone/geo-update.js standalone/GEOIP-LICENSE.md standalone/firewalla-blocked.service standalone/firewalla-blocked.timer standalone/firewalla-geoip.service standalone/firewalla-geoip.timer extension/countryCodes/en.json alarm/AlarmCore.js standalone/alerts.js standalone/system-log.js net2/QoSCore.js standalone/qos.js alarm/CategoryDomain.js standalone/apps.js standalone/app-domains.json net2/DomainLookup.js standalone/custom-rules.js net2/TagCore.js standalone/groups.js alarm/ScheduleCore.js net2/HostRecords.js net2/hostIdentity.js standalone/hosts.js standalone/runtime.js standalone/quarantine.js standalone/policies.js api/local-server.js api/public/dashboard/js/local.js
           api/public/dashboard/local.html api/public/dashboard/css/local.css)
  [[ -f $app/standalone/watchdog.js ]] || changes+=(standalone/watchdog.js)
  if (( ads )); then changes+=(standalone/subscriptions.js standalone/adblock-ui.js); fi
  if [[ ${phase16:-0} == 1 ]]; then changes+=(standalone/backup.js standalone/watchdog.js standalone/audit.sh standalone/install-services.sh standalone/check-runtime.js); fi
  if [[ ${phase13:-0} == 1 ]]; then
    changes+=(standalone/lan-web.js)
    flowModules+=(standalone/zeek/capture.js)
  fi
  if [[ ${phase14:-0} == 1 ]]; then
    [[ -f $units/firewalla-network.service.d/doh.conf ]] || die 'Run --doh and reboot before upgrading LAN services'
    changes+=(standalone/doh.js standalone/unbound.js standalone/firewalla-unbound.service)
  fi
  # The API also imports flow history. Older routers lack the shared 6D modules.
  flow_changed=0
  for f in "${flowModules[@]}"; do
    if ! cmp -s "$app/$f" "$work/app/$f"; then
      changes+=("$f")
      if [[ $f != standalone/zeek/history.js ]]; then flow_changed=1; fi
    fi
  done
  if (( flow_changed )); then
    if systemctl is-active --quiet firewalla-zeek; then capture=1; fi
    if systemctl is-failed --quiet firewalla-zeek && systemctl is-enabled --quiet firewalla-zeek; then capture=1; fi
  fi
  for f in "${changes[@]}"; do
    [[ ! -L $app/$f && $(realpath -m "$app/$f") == "$app/$f" ]] || die "Unexpected link at $f"
    if [[ $f == *.js ]]; then "$app/bin/node" --check "$work/app/$f"; fi
    if [[ ! -e $app/$f ]]; then
      case "$f" in
        standalone/install-services.sh|standalone/firewalla-unbound.service|standalone/unbound.js|standalone/services.js|standalone/lan-time.js|standalone/firewalla-extra@.service|standalone/lan-mdns.js|firerouter/plugins/mdns_reflector/default_avahi_daemon_config|standalone/iptv.js|standalone/guest.js|extension/captiveportal/pages/layout.html|extension/captiveportal/pages/login.html|standalone/radius-local.js|standalone/public-ip.js|standalone/pppoe.js|firerouter/etc/ppp.conf.template|standalone/balance.js|standalone/port-lan.js|standalone/vlan-vpn.js|standalone/path-audit.js|standalone/network-recovery.js|standalone/service-health.js|standalone/service-upgrade.sh|standalone/management.js|standalone/budgets.js|standalone/discovery.js|standalone/insights.js|standalone/exposure.js|standalone/geo-inbound.js|standalone/blocked.js|sensor/aclRecord.js|standalone/firewalla-blocked.service|standalone/firewalla-blocked.timer|standalone/security.js|standalone/rule-stats.js|sensor/RuleStat.js|standalone/vpn-routing.js|standalone/openvpn.js|standalone/firewalla-openvpn@.service|extension/vpnclient/OvpnConfig.js|vpn/Default.txt|vpn/server_config.txt|extension/vpnclient/wgProfile.js|standalone/wireguard.js|extension/wireguard/render.js|firerouter/plugins/interface/wg_mtu.js|net2/hostsFile.js|standalone/local-dns.js|firerouter/plugins/interface/sub_prefix.js|firerouter/core/ipv6.js|standalone/ipv6.js|standalone/firewalla-ipv6.service|extension/portforward/rules.js|standalone/nat.js|extension/dnsmasq/reservation.js|standalone/addressing.js|firerouter/util/route_args.js|standalone/policy-routing.js|firerouter/util/policy_rule.js|standalone/standby.js|standalone/firewalla-standby.service|firerouter/core/failback.js|firerouter/core/standby.js|standalone/segments.js|standalone/routed-lan.js|standalone/firewalla-vlan@.service|firerouter/core/forwarding.js|firerouter/core/vlan_lan.js|standalone/vlans.js|firerouter/plugins/interface/vlan.js|sensor/retentionCore.js|standalone/identity.js|sensor/detectionCore.js|util/WlanVendorInfo.js|standalone/zeek/fingerprints.js|standalone/firewalla-schedule.service|standalone/diagnostics.js|alarm/PolicyMatch.js|standalone/intrusion.js|standalone/protect.js|standalone/public-address.js|alarm/ActiveProtectCore.js|standalone/quotas.js|sensor/dataPlanCore.js|standalone/geo.js|control/CountryCore.js|vendor_lib/geoip-lite/countryRecord.js|standalone/geoip-country.dat|standalone/geoip-country6.dat|standalone/geo-update.js|standalone/GEOIP-LICENSE.md|standalone/firewalla-geoip.service|standalone/firewalla-geoip.timer|extension/countryCodes/en.json|alarm/AlarmCore.js|standalone/alerts.js|standalone/system-log.js|standalone/watchdog.js|net2/QoSCore.js|standalone/qos.js|alarm/CategoryDomain.js|standalone/apps.js|standalone/app-domains.json|net2/DomainLookup.js|standalone/custom-rules.js|net2/TagCore.js|standalone/groups.js|alarm/ScheduleCore.js|standalone/quarantine.js|standalone/runtime.js|standalone/hosts.js|net2/HostRecords.js|net2/hostIdentity.js|net2/flowStats.js|net2/zeekRecords.js) continue ;;
      esac
    fi
    [[ -f $app/$f && ! -L $app/$f ]] || die "Missing managed $f"
    install -D -m 0644 "$app/$f" "$work/old/$f"
  done
  if ! command -v tcpdump >/dev/null || [[ ! -x /usr/sbin/nft || ! -x /usr/sbin/tc || ! -x /usr/sbin/ipset || ! -s /usr/share/nmap/nmap-mac-prefixes ]]; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update
    apt-get install -y --no-install-recommends nftables iproute2 ipset nmap-common tcpdump
  fi
  unshare --net "$app/bin/node" --no-addons "$work/app/standalone/geo.js" selftest
  unshare --net "$app/bin/node" --no-addons "$work/app/standalone/blocked.js" selftest
  # Exercise the kernel MAC match in a disposable namespace, never the live chain.
  unshare --net bash -ec '
    ip link add testlan type dummy
    iptables -N FIREWALLA_POLICY
    "$1" --no-addons "$2" selftest
    iptables -C FIREWALLA_POLICY -m mac --mac-source 02:00:00:00:00:01 -j DROP
    for proto in tcp udp; do
      iptables -C FIREWALLA_POLICY -d 192.0.2.0/24 -p "$proto" -m "$proto" --dport 8000:8100 -m mac --mac-source 02:00:00:00:00:02 -j DROP
    done
  ' check "$app/bin/node" "$work/app/standalone/policies.js"
  if ! unshare --net bash -ec '
    ip link add testlan type dummy
    ip link add testwan type dummy
    ip link set testlan up
    ip link set testwan up
    "$1" --no-addons "$2" selftest
  ' check "$app/bin/node" "$work/app/standalone/qos.js"; then
    if [[ ${check_qos:-0} == 1 ]]; then die 'Smart Queue self-test failed. Check HTB, fq_codel, cls_fw and cls_flower support. No live queues changed.'; fi
    echo 'Smart Queue kernel check failed. Check HTB, fq_codel, cls_fw and cls_flower support before enabling.' >&2
  else
    echo 'Smart Queue kernel check passed on isolated interfaces.'
  fi
  if ! getent group firewalla-device >/dev/null; then groupadd --system firewalla-device; fi
  [[ -z $(getent group firewalla-device | cut -d: -f4) ]] || die 'Expected a dedicated empty firewalla-device group'
  check_vlan_unit
  rollback_devices() {
    trap - EXIT
    set +e
    rollback_vlan_unit
    if [[ ! -f $work/existing-firewalla-blocked.timer ]]; then systemctl disable --now firewalla-blocked.timer; fi
    if [[ ! -f $work/existing-firewalla-geoip.timer ]]; then systemctl disable --now firewalla-geoip.timer; fi
    if [[ ! -f $work/existing-firewalla-schedule.timer ]]; then systemctl disable --now firewalla-schedule.timer; fi
    for unit in firewalla-schedule.timer firewalla-schedule.service firewalla-geoip.timer firewalla-geoip.service firewalla-blocked.timer firewalla-blocked.service; do
      if [[ -f $work/old-$unit ]]; then install -m 0644 "$work/old-$unit" "$units/$unit"
      elif [[ ! -f $work/existing-$unit ]]; then rm -f "$units/$unit"; fi
    done
    if [[ ! -f $work/existing ]]; then
      systemctl disable --now firewalla-device.socket
      rm -f "$units/$drop" "$units/firewalla-device.socket" "$units/firewalla-device@.service"
    fi
    if (( ads )); then
      for f in "${adUnits[@]}"; do
        if [[ ! -f $work/existing-$f ]]; then systemctl disable --now "$f"; rm -f "$units/$f"; fi
      done
    fi
    if [[ ! -f $work/qexisting ]]; then rm -f "$units/$qdrop"; fi
    for f in "${changes[@]}"; do
      if [[ -f $work/old/$f ]]; then install -m 0644 "$work/old/$f" "$app/$f"
      else rm -f "$app/$f"; fi
    done
    systemctl daemon-reload
    if [[ -f $work/extras/saved ]]; then
      bash "$work/app/standalone/service-upgrade.sh" restore "$work" || echo 'Optional service rollback incomplete. Check the console.' >&2
    fi
    if [[ -f $work/zeek-restart ]]; then
      systemctl reset-failed firewalla-zeek
      systemctl restart firewalla-zeek
    fi
    systemctl restart firewalla@api
    cleanup
    die 'Device control installation failed. Check the service journal.'
  }
  if [[ -f $units/$drop ]]; then touch "$work/existing"; fi
  if [[ -f $units/$qdrop ]]; then touch "$work/qexisting"; fi
  trap rollback_devices EXIT
  if [[ ${phase14:-0} == 1 ]]; then
    bash "$work/app/standalone/service-upgrade.sh" snapshot "$work"
    bash "$work/app/standalone/install-services.sh"
  fi
  install_vlan_unit
  install -D -m 0644 "$work/app/standalone/quarantine.conf" "$units/$qdrop"
  install -m 0644 "$work/app/standalone/"firewalla-device{.socket,@.service} "$units/"
  install -m 0644 "$work/app/standalone/"firewalla-{schedule,geoip,blocked}.{service,timer} "$units/"
  install -D -m 0644 "$work/app/standalone/device.conf" "$units/$drop"
  for f in "${changes[@]}"; do
    install -D -m 0644 "$work/app/$f" "$app/$f.new"
    mv -f "$app/$f.new" "$app/$f"
  done
  if (( ads )); then
    for f in "${adUnits[@]}"; do install -m 0644 "$work/app/standalone/$f" "$units/"; done
  fi
  systemctl daemon-reload
  systemctl enable --now firewalla-device.socket firewalla-schedule.timer firewalla-geoip.timer
  # Node resolves package metadata from cwd. The probe user cannot enter a private home.
  cd "$app"
  "$app/bin/node" --no-addons -e 'require("./standalone/zeek/history"); require("./net2/HostRecords")'
  if (( capture )); then
    touch "$work/zeek-restart"
    systemctl reset-failed firewalla-zeek
    systemctl restart firewalla-zeek
    for _ in {1..75}; do
      if grep -qs '"state":"running"' /run/firewalla-zeek/status.json && ! grep -qs flowError /run/firewalla-zeek/status.json; then
        touch "$work/zeek-ready"; break
      fi
      sleep 2
    done
    [[ -f $work/zeek-ready ]] || die 'Zeek heartbeat failed'
  fi
  if (( ads )); then
    systemctl enable --now firewalla-adblock-ui.socket
    systemctl enable firewalla-adblock-ui.service
    systemctl restart firewalla-adblock-ui.service
    setpriv --reuid=nobody --regid=firewalla-device --clear-groups "$app/bin/node" --no-addons -e '
      require(process.argv[1]).sendDevice({action:"status"},"/run/firewalla-adblock-ui.sock")
        .then(s=>{if (!s.stats) process.exitCode=1;})' "$app/standalone/policies.js"
    echo 'Existing Ad Block service passed its health check.'
  fi
  setpriv --reuid=nobody --regid=firewalla-device --clear-groups "$app/bin/node" --no-addons "$app/standalone/policies.js" probe
  if systemctl restart firewalla@api && curl -q -fs --noproxy '*' --retry 5 --retry-connrefused --max-time 5 http://127.0.0.1:8838/dashboard/ >/dev/null; then
    systemctl enable --now firewalla-blocked.timer
    if [[ ${phase13:-0} == 1 ]]; then
      "$app/bin/node" --no-addons "$app/standalone/policies.js" tick
      if systemctl is-active --quiet firewalla-lan-web; then systemctl restart firewalla-lan-web; fi
    fi
    if [[ -f $work/extras/saved ]]; then
      bash "$work/app/standalone/service-upgrade.sh" restart "$work"
      bash "$work/app/standalone/service-upgrade.sh" audit "$work"
    fi
    trap cleanup EXIT
    if [[ ${phase16:-0} == 1 ]]; then
      echo 'Phase 16 installed. Run --security and --audit on the confirmed router.'
    elif [[ ${phase15:-0} == 1 ]]; then
      echo 'Phase 15 installed. Sign back in and open Network.'
    elif [[ ${phase14:-0} == 1 ]]; then
      echo 'Phase 14 installed. Sign back in and open Network for the DNS resolver and optional LAN services.'
    elif [[ ${phase13:-0} == 1 ]]; then
      echo 'Phase 13 ready. Sign back in for device services, alerts and app time. Suricata remains opt-in.'
    elif [[ ${policies:-0} == 1 ]]; then
      echo 'Policy management ready. Sign back in and open Rules to check a connection.'
    elif [[ ${intrusion:-0} == 1 ]]; then
      echo 'Intrusion controls ready. Sign back in and check Intrusion Detection for live LAN capture.'
    elif [[ ${protect:-0} == 1 ]]; then
      echo 'Active Protect ready. Sign back in and open Active Protect to review protection and threat subscriptions.'
    elif [[ ${identify:-0} == 1 ]]; then
      echo 'Device identification ready. Sign back in and open Devices > Identity.'
    elif [[ ${quotas:-0} == 1 ]]; then
      echo 'Data quotas ready. Sign back in and open Quotas. Use Zeek on the LAN for accounting.'
    elif [[ ${destination_rules:-0} == 1 ]]; then
      "$app/bin/node" --no-addons "$app/standalone/policies.js" tick
      echo 'Rules ready. Sign back in to manage firewall, network, group and device rules, weekly hours and expiration.'
    elif [[ ${geo_blocking:-0} == 1 ]]; then
      echo "IPv4 and IPv6 Geo-Blocking installed. Allow one policy refresh. Inbound IPv6 supports firewall and network scopes. IPv6 routing unchanged."
    elif [[ ${blocked_traffic:-0} == 1 ]]; then
      echo "Blocked Traffic installed. Sign back in and allow a minute for the first samples."
    elif [[ ${geoip:-0} == 1 ]]; then
      echo "Daily GeoIP checks enabled. Open Geo-Blocking after the next policy check."
    elif [[ ${rule_stats:-0} == 1 ]]; then
      echo 'Rule statistics installed. Open Rules or Geo-Blocking after the next one-minute policy check.'
    elif [[ ${regions:-0} == 1 ]]; then
      echo 'Country and region blocking ready. Sign back in and open Geo-Blocking. Routing unchanged.'
    elif [[ ${check_qos:-0} == 1 ]]; then
      echo 'Device controls ready. Sign back in and open Smart Queue to configure QoS. Routing unchanged.'
    else
      echo 'Device controls ready. Sign back in and open Alerts to review local notifications. Routing unchanged.'
    fi
    exit 0
  fi
  die 'Dashboard failed its startup check.'
fi
if [[ ${1:-} == --confirm-hardening ]]; then
  [[ $(systemctl show -p ActiveState --value "$guard") == activating ]] || die 'No firewall trial in progress'
  NODE_PATH="$app/firerouter/node_modules" "$app/bin/node" --no-addons "$app/standalone/hardening.js" confirm "$2"
  systemctl start "$guard"
  systemctl enable "$guard"
  echo 'Firewall confirmed and enabled. Router boot setting unchanged.'
  exit 0
fi
case $(systemctl show -p ActiveState --value "$guard") in
  inactive|failed) ;;
  *) die 'Firewall is busy or active. Leaving networking untouched.' ;;
esac
if systemctl is-enabled --quiet "$guard" 2>/dev/null; then
  die 'Firewall is enabled. Leaving networking untouched.'
fi
if [[ ${1:-} == --harden ]]; then
  [[ ! -L $app && -f $app/.firewalla-managed ]] || die 'Managed installation required'
  [[ $(systemctl show -p ActiveState --value firewalla-network.service) == active ]] || die 'Start and confirm routing first'
  for tool in iptables iptables-restore ip6tables ip6tables-restore; do
    [[ -x /usr/sbin/$tool ]] || die "Missing $tool from Ubuntu iptables package"
  done
  work=$(mktemp -d /run/firewalla.XXXXXXXX)
  sources "$work/app"
  for f in net2/Iptables.js firerouter/core/ubuntu.js scripts/NODE_MODULES_REVISION.gold; do
    cmp -s "$app/$f" "$work/app/$f" || die "Incompatible router file $f"
  done
  for file in "$app/standalone/hardening.js" "$units/$guard"; do
    if [[ -e $file || -L $file ]]; then
      [[ ! -L $file ]] && cmp -s "$work/app/standalone/${file##*/}" "$file" || die "Unexpected existing $file"
    fi
  done
  install -m 0644 "$work/app/standalone/hardening.js" "$app/standalone/"
  install -m 0644 "$work/app/standalone/$guard" "$units/"
  NODE_PATH="$app/firerouter/node_modules" "$app/bin/node" --no-addons "$app/standalone/hardening.js" prepare "$2"
  NODE_PATH="$app/firerouter/node_modules" unshare --net "$app/bin/node" --no-addons "$app/standalone/hardening.js" selftest
  systemctl daemon-reload
  systemctl start --no-block "$guard"
  for ((i=0; i<90; i++)); do
    [[ $(systemctl show -p ActiveState --value "$guard") != failed ]] || die 'Firewall failed. Check journalctl -u firewalla-hardening'
    [[ -s /run/firewalla-hardening/pending ]] && break
    sleep 1
  done
  if [[ ! -s /run/firewalla-hardening/pending ]]; then
    systemctl stop "$guard"
    die 'Firewall did not become ready'
  fi
  echo 'Firewall trial ready. Keep this session open.'
  echo 'Within 180 seconds, use a second SSH connection and run sudo bash install-firewalla-ubuntu.sh --confirm-hardening "$SSH_CONNECTION"'
  exit 0
fi
if systemctl is-active --quiet firewalla-network.service || systemctl is-enabled --quiet firewalla-network.service 2>/dev/null; then
  die 'An existing router service is active or enabled. Leaving networking untouched.'
fi
upgrade=0
if [[ -e $app || -L $app ]]; then
  [[ ! -L $app && -f $app/.firewalla-managed ]] || die "Unmanaged installation at $app"
  upgrade=1
  if [[ -e $units/$speedConf || -L $units/$speedConf ]]; then
    cmp -s "$app/standalone/speed.conf" "$units/$speedConf" || die "Unmanaged $speedConf"
  fi
  if [[ -e $units/$monitorConf || -L $units/$monitorConf ]]; then
    cmp -s "$app/standalone/monitor.conf" "$units/$monitorConf" || die "Unmanaged $monitorConf"
  fi
  if [[ -e $units/firewalla-zeek.service || -L $units/firewalla-zeek.service ]]; then
    cmp -s "$app/standalone/zeek/firewalla-zeek.service" "$units/firewalla-zeek.service" ||
      die 'Existing unmanaged or modified firewalla-zeek.service'
  fi
else
  for file in "${files[@]}"; do
    [[ ! -e $units/$file && ! -L $units/$file ]] || die "Existing unit $file"
  done
fi
install -d /opt
work=$(mktemp -d /opt/.firewalla-install.XXXXXXXX)
if (( interactive )); then
  install_kind=clean
  if (( upgrade )) || [[ -e /etc/firewalla ]]; then install_kind=retry; fi
  # A prior interrupted release may have created the base tree before any policy state.
  wizard_kind=$install_kind
  if [[ $install_kind == retry && ! -e /etc/firewalla/trial-saved &&
        ! -e /etc/firewalla/protect.json && ! -e /etc/firewalla/intrusion.json &&
        ! -e /etc/firewalla/new-devices.json && ! -e /etc/firewalla/adblock/devices.json &&
        ! -e /etc/firewalla/adblock/normal.txt && ! -e /etc/firewalla/adblock/subscriptions.json ]] &&
     { [[ ! -e /etc/firewalla/adblock/servers ]] || [[ $(head -n 1 /etc/firewalla/adblock/servers) == '# off' ]]; }; then
    wizard_kind=clean
  fi
  if [[ $install_kind == retry && ! -e /etc/firewalla/setup-pending.json && $wizard_kind != clean ]]; then
    echo 'Existing settings found without a pending feature record. Review protection settings after installation.'
  fi
  install -m 0600 "$self" "$work/installer"
  self=$work/installer
  sources "$work/app"
  if [[ -d /run/firewalla-setup && ! -L /run/firewalla-setup && -f /run/firewalla-setup/reverted &&
        ! -e /etc/firewalla/safeguard-checkpoint ]] && ! systemctl is-active --quiet firewalla-trial; then
    mv /run/firewalla-setup "$work/reverted"
  fi
  for file in /etc/firewalla/{network.json,confirmed,hardening.json,safeguard-checkpoint} /run/firewalla-setup; do
    [[ ! -e $file && ! -L $file ]] || die "Existing router state at $file. Clean setup only."
  done
  for file in firewalla-openvpn@.service firewalla-ipv6.service firewalla-standby.service firewalla-vlan@.service firewalla-hardening.service firewalla-recover.service firewalla-watchdog.{service,timer}; do
    if [[ -e $units/$file || -L $units/$file ]]; then
      [[ ! -L $units/$file ]] && cmp -s "$units/$file" "$work/app/standalone/$file" || die "Unexpected existing $file"
    fi
  done
  for cmd in python3 ip ss; do command -v "$cmd" >/dev/null || die "Missing wizard prerequisite $cmd (python3 and iproute2 required)"; done
  systemctl is-active --quiet systemd-resolved || die 'The default LAN DNS upstream requires systemd-resolved'
  systemctl is-active --quiet systemd-networkd || die 'Use Ubuntu Server with systemd-networkd'
  [[ $(cat /proc/sys/net/ipv4/ip_forward) == 0 ]] || die 'Use a dedicated host with forwarding off'
  [[ -z $(ss -H -ltn 'sport = :80') ]] || die 'TCP port 80 already in use'
  for port in 1053 1054 1055 1056 1057 1058 1059 1060; do
    [[ -z $(ss -H -lntu "sport = :$port") ]] || die "Port $port already in use. Existing listener left untouched."
  done
  native=firewalla-dns-native.service
  if [[ -e $units/$native || -L $units/$native ]]; then
    [[ ! -L $units/$native ]] && cmp -s "$units/$native" "$work/app/standalone/$native" || die 'Unexpected native DNS unit'
  fi
  python3 -IB "$work/app/standalone/preflight.py" --hardware
  python3 -IB "$work/app/standalone/wizard.py" "$work" "${2:-${SSH_CONNECTION:-}}" "$wizard_kind"
  # No reads from the terminal after the wizard approves the full installation.
  export NEEDRESTART_MODE=l GIT_TERMINAL_PROMPT=0
  exec </dev/null
  python3 -IB "$work/app/standalone/full-install.py" remember "$work/features.json"
  if [[ -f $work/owner.hash ]]; then
    install -d -m 0755 /etc/firewalla
    staged_owner=$(mktemp /etc/firewalla/.owner.XXXXXXXX)
    install -m 0600 "$work/owner.hash" "$staged_owner"
    ln -T "$staged_owner" /etc/firewalla/admin.sha256 || die 'Owner credential already exists'
    unlink "$staged_owner"
  fi
  grep -Eq '^(scrypt-v1:[a-f0-9]{32}:)?[a-f0-9]{64}$' /etc/firewalla/admin.sha256 || die 'Invalid owner credential'
  progress 1 'Installing Ubuntu packages and checking kernel support'
  zeek_interface=$(cat "$work/lan")
fi
export DEBIAN_FRONTEND=noninteractive
apt-get update
for package in redis-server redis-tools; do
  LC_ALL=C apt-cache policy "$package" | awk '/Candidate:/ && $2 != "(none)" {found=1} END {exit !found}' ||
    die "No installation candidate for $package. Check connectivity and enable Ubuntu Universe, then retry."
done
# Keep the firewall a client. Preserve any existing iperf3 installation.
if ! dpkg-query -W -f='${Status}' iperf3 2>/dev/null | grep -qx 'install ok installed'; then
  echo 'iperf3 iperf3/start_daemon boolean false' | debconf-set-selections
fi
apt-get install -y --no-install-recommends ca-certificates curl git openssl xz-utils \
  python3 tcpdump util-linux kmod passwd diffutils tar gzip redis-server redis-tools iputils-ping bind9-dnsutils iperf3 openvpn wireguard-tools iproute2 iptables nftables ipset nmap-common dnsmasq-base netplan.io procps
if (( !interactive )); then sources "$work/app"; fi
new=$work/app
if (( interactive )); then
  bash "$new/standalone/audit.sh" tools
  # Minimal Ubuntu kernels sometimes split packet filters and queue modules out.
  extras=linux-modules-extra-$(uname -r)
  for module in tun wireguard 8021q dummy sch_htb sch_fq_codel cls_fw cls_flower xt_time xt_set ip_set_hash_net; do
    if ! modprobe --dry-run "$module" 2>/dev/null; then
      if apt-cache show "$extras" >/dev/null 2>&1; then
        apt-get install -y --no-remove --no-install-recommends "$extras"
      fi
      break
    fi
  done
  modprobe 8021q
  # Exercise the same time match used by intrusion prevention before changing ports.
  unshare --net iptables -A FORWARD -m time --datestop 2037-01-01T00:00:00 -j DROP
fi
progress 2 'Preparing Zeek, Node.js 24 and pinned dependencies'
source "$new/standalone/zeek/setup.sh"
if [[ -n $zeek_interface ]]; then
  zeek_interface=$(choose_interface "$zeek_interface")
  install_zeek
fi
# Install a private runtime so other applications keep their Node version.
node=node-v24.24.0-linux-x64
curl -q -fsSL --retry 3 --proto '=https' --proto-redir '=https' \
  "https://nodejs.org/dist/v24.24.0/$node.tar.xz" -o "$work/node.tar.xz"
[[ $(digest "$work/node.tar.xz") == e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17 ]] ||
  die 'Node archive checksum mismatch'
tar -xJf "$work/node.tar.xz" -C "$new" --strip-components=1 "$node/bin/node"
bash "$new/standalone/dependencies.sh"
rev=$(cat "$new/scripts/NODE_MODULES_REVISION.gold")
bundle=$new/.standalone/$rev
mv "$bundle/.git" "$work/git-metadata"
chmod 755 "$new" "$new/.standalone" "$bundle"
(
  cd "$new"
  progress 3 'Validating runtime, VPN and routing in isolated networks'
  bin/node --no-addons standalone/bundle-integrity.js
  export NODE_PATH="$bundle/node_modules" FIREWALLA_STANDALONE=1
  unshare --net bin/node --no-addons standalone/check-runtime.js full
  if (( interactive )); then
    unshare --net bin/node --no-addons standalone/vlans.js selftest
    unshare --net bin/node --no-addons standalone/standby.js selftest
    modprobe tun
    unshare --net bin/node --no-addons standalone/openvpn.js selftest
    modprobe wireguard
    wg_selftest bin/node standalone/wireguard.js
  fi
  unshare --net bin/node --no-addons standalone/geo.js selftest
  bin/node --no-addons -e 'require("./standalone/hardening"); require("./standalone/main"); require("./api/app-local"); require("./firerouter/core/standalone")'
  bin/node --no-addons firerouter/core/ubuntu.js firerouter/network/ubuntu.example.json >/dev/null
  bin/node --no-addons standalone/policies.js preview standalone/policies.example.json >/dev/null
)
systemctl enable --now redis-server.service
[[ $(redis-cli -h 127.0.0.1 ping) == PONG ]] || die 'Local Redis unavailable'
if [[ $(redis-cli --raw exists host:active:mac) == 1 && $(redis-cli --raw get firewalla:standalone:host-index) != v1 ]]; then
  die 'Existing Firewalla host index. Use a dedicated Redis database.'
fi
if (( !upgrade )); then
  [[ -z $(ss -H -ltn 'sport = :8837 or sport = :8838') ]] || die 'Ports 8837 and 8838 must be free'
fi
getent group firewalla-flows >/dev/null || groupadd --system firewalla-flows
install -d -m 0755 /etc/firewalla "$units/firewalla@api.service.d"
credential=/etc/firewalla/admin.sha256
if [[ ! -e $credential ]]; then
  (( !interactive )) || die 'Owner credential missing after setup'
  "$new/bin/node" "$new/standalone/admin.js" "$credential"
else
  [[ -f $credential && ! -L $credential ]] && grep -Eq '^(scrypt-v1:[a-f0-9]{32}:)?[a-f0-9]{64}$' "$credential" || die 'Invalid administrator credential'
  echo 'Owner credential preserved.'
fi
chmod 600 "$credential"
touch "$new/.firewalla-managed"

install_units() {
  install -m 0644 "$app/standalone/firewalla@.service" "$app/standalone/firewalla-network.service" "$units/"
  install -m 0644 "$app/standalone/firewalla-api.conf" "$units/firewalla@api.service.d/credentials.conf"
  if [[ -f "$app/standalone/zeek/firewalla-zeek.service" ]]; then
    install -m 0644 "$app/standalone/zeek/firewalla-zeek.service" "$units/"
  else
    rm -f "$units/firewalla-zeek.service"
  fi
  if [[ -f "$app/standalone/monitor.conf" ]]; then
    install -D -m 0644 "$app/standalone/monitor.conf" "$units/$monitorConf"
  else
    rm -f "$units/$monitorConf"
  fi
  if [[ -f "$app/standalone/speed.conf" ]]; then
    install -D -m 0644 "$app/standalone/speed.conf" "$units/$speedConf"
  else
    rm -f "$units/$speedConf"
  fi
  systemctl daemon-reload
}
rollback() {
  local status=$?
  trap - EXIT
  set +e
  echo 'Startup failed. Restoring previous service installation.' >&2
  systemctl disable --now "${services[@]}" firewalla@monitor.service firewalla@speed.service
  if [[ -d $app ]]; then mv "$app" "$work/failed" || exit 1; fi
  if (( upgrade )); then
    mv "$work/previous" "$app" || exit 1
    install_units
    systemctl enable --now "${services[@]}"
    if [[ -f "$app/standalone/monitor.conf" ]]; then systemctl enable --now firewalla@monitor.service; fi
    if [[ -f "$app/standalone/speed.conf" ]]; then systemctl enable --now firewalla@speed.service; fi
  else
    for file in "${files[@]}"; do rm -f -- "$units/$file"; done
    systemctl daemon-reload
  fi
  cleanup
  exit "$status"
}
if (( upgrade )); then
  if [[ -f "$app/standalone/monitor.conf" ]]; then systemctl stop firewalla@monitor.service; fi
  if [[ -f "$app/standalone/speed.conf" ]]; then systemctl stop firewalla@speed.service; fi
  systemctl stop "${services[@]}"
  mv "$app" "$work/previous"
fi
trap rollback EXIT
mv "$new" "$app"
progress 4 'Starting FireRouter, FireMain, dashboard and monitoring'
install_units
started=$(date +%s)
systemctl enable --now "${services[@]}" firewalla@monitor.service firewalla@speed.service
ready() {
  local service heartbeat
  for service in "${services[@]}" firewalla@monitor.service firewalla@speed.service; do systemctl is-active --quiet "$service" || return 1; done
  curl -q --noproxy '*' -fsS --max-time 2 http://127.0.0.1:8837/v1/config/interfaces >/dev/null || return 1
  curl -q --noproxy '*' -fsS --max-time 2 http://127.0.0.1:8838/dashboard/ >/dev/null || return 1
  [[ $(curl -q --noproxy '*' -s --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:8838/v1/system/status) == 401 ]] || return 1
  for service in quality speed; do
    heartbeat=$(redis-cli --raw GET "firewalla:standalone:$service:alive") || return 1
    [[ $heartbeat =~ ^[0-9]{13}$ ]] && (( heartbeat >= started*1000 )) || return 1
  done
  redis-cli --raw GET firewalla:standalone:network | "$app/bin/node" -e '
    const snap = JSON.parse(require("fs").readFileSync(0,"utf8") || "null");
    if (!(snap?.observedAt >= Number(process.argv[1])*1000 && snap.interfaces?.length)) process.exit(1)
  ' "$started"
}
for attempt in {1..30}; do
  if ready 2>/dev/null; then
    trap cleanup EXIT
    if (( interactive )); then
      progress 5 'Starting LAN capture and preparing native DNS and protection'
    else
      echo 'Dashboard ready at http://127.0.0.1:8838/dashboard/ (local only). Routing remains off.'
    fi
    if [[ -n $zeek_interface ]]; then
      activate_zeek "$zeek_interface"
    elif systemctl is-active --quiet firewalla-zeek.service; then
      systemctl restart firewalla-zeek.service
    fi
    check_dns_policy "$app"
    install_adblock
    if (( !interactive )); then echo 'Ad block installed. Filtering is opt-in.'; fi
    if (( interactive )); then
      # Finish downloads and native compilation with the original uplink intact.
      bash "$app/standalone/install-services.sh"
      bash "$app/standalone/install-doh.sh" clean
      bash "$app/standalone/native-build.sh"
      install -m 0644 "$app/standalone/$native" "$units/$native"
      systemctl daemon-reload
      systemctl enable "$native"
      python3 -IB "$app/standalone/full-install.py" prepare "$work/features.json"
      bash "$app/standalone/audit.sh" prepared
      install_updates
      progress 6 "Starting protected routing and DHCP"
      launch_trial
    fi
    exit 0
  fi
  sleep 2
done
die 'Readiness timeout. Check journalctl -u firewalla@router -u firewalla@main -u firewalla@api'
exit 1
