#!/usr/bin/env bash
# Stage only the selected application files and passive Zeek hooks.
set -euo pipefail
cd "$(dirname "$0")/.."
router=${FIREROUTER_HOME:-$PWD/firerouter}
rev=$(cat scripts/NODE_MODULES_REVISION.gold)
[[ $rev =~ ^[0-9a-f]{40}$ && ( ${1:-} == --sources || -f ".standalone/$rev/node_modules/redis/package.json" ) ]] ||
  { echo "Run bash standalone/dependencies.sh first" >&2; exit 1; }
grep -q 'process.env.FIREWALLA_STANDALONE' "$router/service/bin/main.js"
out=$(mktemp -d "${FIREWALLA_STAGE_PARENT:-.standalone}/stage.XXXXXXXX")
mkdir -p "$out"/{standalone,scripts,alarm,sensor,net2,util,api/{bin,routes,public/dashboard/{css,js}},firerouter/{service/bin,core}} "$out/.standalone"
mkdir -p "$out"/{platform,firerouter/platform}
cp platform/{PlatformLoader,UbuntuPlatform}.js "$out/platform/"
cp "$router/platform/PlatformLoader.js" "$out/firerouter/platform/"
for file in standalone/install-services.sh standalone/unbound.js standalone/firewalla-unbound.service extension/unbound/unbound.template.conf standalone/services.js standalone/lan-time.js standalone/firewalla-extra@.service standalone/lan-mdns.js firerouter/plugins/mdns_reflector/default_avahi_daemon_config standalone/iptv.js standalone/guest.js extension/captiveportal/pages/layout.html extension/captiveportal/pages/login.html standalone/radius-local.js standalone/public-ip.js standalone/pppoe.js firerouter/etc/ppp.conf.template standalone/balance.js standalone/port-lan.js standalone/vlan-vpn.js standalone/path-audit.js standalone/network-recovery.js standalone/service-health.js standalone/service-upgrade.sh standalone/management.js standalone/budgets.js standalone/discovery.js standalone/insights.js standalone/exposure.js standalone/geo-inbound.js standalone/blocked.js sensor/aclRecord.js standalone/firewalla-blocked.service standalone/firewalla-blocked.timer standalone/geo.js control/CountryCore.js vendor_lib/geoip-lite/countryRecord.js standalone/geoip-country.dat standalone/geoip-country6.dat standalone/geo-update.js standalone/GEOIP-LICENSE.md standalone/firewalla-geoip.service standalone/firewalla-geoip.timer extension/countryCodes/en.json; do
  mkdir -p "$out/$(dirname "$file")"
  cp "$file" "$out/$file"
done
mkdir -p "$out/extension/dnscrypt"
cp extension/dnscrypt/{config.js,defaultServers.json,dnscrypt.template.toml,LICENSE} "$out/extension/dnscrypt/"
cp standalone/{bypass.js,family.js,firewalla-family.service,firewalla-family.timer,install-doh.sh,doh.js,doh.conf,firewalla-doh@.service,subscriptions.js,dns-history.js,native-build.sh,native-dns.js,firewalla-dns-native.service,adblock-ui.js,adblock-stats.js,firewalla-adblock-ui.socket,firewalla-adblock-ui.service,dns-policy.js,firewalla-dns-policy.service,firewalla-dns-plain.service,adblock.sh,adblock.js,adblock.conf,firewalla-adblock.service,firewalla-adblock.timer} "$out/standalone/"
python3 -IB -c 'import json; print(json.dumps(json.load(open("net2/config.json"))["sensors"]["SafeSearchPlugin"]))' > "$out/sensor/safe-search.json"
cp sensor/{RuleStat,adblockCore,dnsAuditCore,familyCore}.js "$out/sensor/"
cp util/domainRules.js "$out/util/"
python3 -IB -c 'import json; print(json.dumps(json.load(open("net2/config.json"))["sensors"]["AppTimeUsageSensor"]["appConfs"]))' > "$out/standalone/app-domains.json"
cp util/WlanVendorInfo.js "$out/util/"
mkdir -p "$out/extension/dnsmasq"
cp extension/dnsmasq/reservation.js "$out/extension/dnsmasq/"
mkdir -p "$out/extension/portforward"
cp extension/portforward/rules.js "$out/extension/portforward/"
mkdir -p "$out/extension/wireguard" "$out/extension/vpnclient"
cp extension/vpnclient/wgProfile.js "$out/extension/vpnclient/"
cp extension/wireguard/render.js "$out/extension/wireguard/"
mkdir -p "$out/vpn"
cp vpn/{Default,server_config}.txt "$out/vpn/"
cp extension/vpnclient/OvpnConfig.js "$out/extension/vpnclient/"
cp standalone/{vpn-routing.js,openvpn.js,firewalla-openvpn@.service,wireguard.js,local-dns.js,ipv6.js,firewalla-ipv6.service,nat.js,addressing.js,policy-routing.js,standby.js,firewalla-standby.service,segments.js,routed-lan.js,firewalla-vlan@.service,vlans.js,watchdog.js,firewalla-watchdog.service,firewalla-watchdog.timer,audit.sh,bundle-integrity.js,security.js} standalone/{public-address,diagnostics,intrusion,protect,identity}.js "$out/standalone/"
cp sensor/detectionCore.js "$out/sensor/"
cp sensor/{dataPlanCore,retentionCore}.js "$out/sensor/"
cp standalone/{quotas.js,backup.js,alerts.js,system-log.js,qos.js,apps.js,rule-stats.js,custom-rules.js,groups.js,hosts.js,check-runtime.js,runtime.js,system.js,lan-web.js,firewalla-lan-web.service,firewalla-wan-web.service,wizard.py,full-install.py,release.py,updates.py,firewalla-update@.service,firewalla-update.timer,firewalla-update-recover.service,safeguard.sh,firewalla-recover.service,preflight.py,lan.js,monitor.js,monitor.conf,speed.js,speed.conf,admin.js,firewalla-api.conf,main.js,sensors.js,hardening.js,firewalla-hardening.service,quarantine.js,quarantine.conf,device.conf,firewalla-schedule.timer,firewalla-schedule.service,firewalla-device.socket,firewalla-device@.service,policies.js,policies.example.json,start.sh,firewalla@.service,firewalla-network.service} "$out/standalone/"
zeek="$out/standalone/zeek"
mkdir -p "$zeek/hooks"
cp standalone/zeek/{fingerprints.js,capture.js,flows.js,history.js,probe.js,setup.sh,local.zeek,firewalla-zeek.service} "$zeek/"
hooks=platform/all/hooks/before_bro
for name in bro-heartbeat bro-long-connection well-known-server-ports; do
  mkdir "$zeek/hooks/$name"
  cp "$hooks/$name/"*.zeek "$zeek/hooks/$name/"
  if [[ -f "$hooks/$name/COPYING" ]]; then cp "$hooks/$name/COPYING" "$zeek/hooks/$name/"; fi
done
cp "$hooks"/{dns-mac-logging,vlan-logging}.zeek "$zeek/hooks/"
cp api/bin/www "$out/api/bin/"
cp api/{app-local,local-server}.js "$out/api/"
cp api/routes/dashboard.js "$out/api/routes/"
cp api/public/dashboard/local.html "$out/api/public/dashboard/"
cp api/public/dashboard/css/{bootstrap.min,local}.css "$out/api/public/dashboard/css/"
cp api/public/dashboard/js/local.js "$out/api/public/dashboard/js/"
cp util/hostNames.js "$out/util/"
cp alarm/{PolicyMatch,ActiveProtectCore,AlarmCore,CategoryDomain,PolicyCore,ScheduleCore}.js "$out/alarm/"
cp sensor/{neighbor6,linkRates,leaseHost,pingStats,speedResults}.js "$out/sensor/"
cp net2/{hostsFile.js,QoSCore.js,DomainLookup.js,TagCore.js,HostRecords.js,hostIdentity.js,SysManager.js,Firewalla.js,InterfaceView.js,main.js,flowEndpoints.js,flowStats.js,zeekRecords.js,networkInfo.js,Constants.js,Iptables.js,isMacAddress.js} "$out/net2/"
cp scripts/NODE_MODULES_REVISION.gold "$out/scripts/"
cp "$router/service/bin/main.js" "$out/firerouter/service/bin/"
for file in core/{ipv6,failback,standby,forwarding,vlan_lan,standalone,ubuntu,ubuntu-network,interface_queries,validate_config}.js \
  plugins/{registry,interface/wg_mtu,interface/sub_prefix,interface/link,interface/vlan,dns/render,dhcp/render,nat/masquerade}.js sensors/wan_probe.js util/{route_args,policy_rule,validation,wan_names}.js etc/dnsmasq.dns.conf.template network/ubuntu.example.json; do
  mkdir -p "$out/firerouter/$(dirname "$file")"
  cp "$router/$file" "$out/firerouter/$file"
done
if [[ ${1:-} == --sources ]]; then
  cp standalone/dependencies.sh "$out/standalone/"
else
  mkdir "$out/.standalone/$rev"
  cp -R ".standalone/$rev/node_modules" "$out/.standalone/$rev/"
fi
ln -s "../.standalone/$rev/node_modules" "$out/firerouter/node_modules"
chmod -R a+rX "$out"
(cd "$out" && pwd -P)
