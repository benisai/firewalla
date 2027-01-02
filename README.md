# Firewalla standalone for Ubuntu

A self-hosted Ubuntu firewall using Firewalla and FireRouter components without Encipher or
Firewalla Cloud. Start with the [Ubuntu installation guide](standalone/README.md),
[dashboard guide](standalone/DASHBOARD.md) and [change notes](CHG-NOTES/).

**[Fresh installation guide](INSTALL.md)** · A dedicated Ubuntu firewall needs **two independent Ethernet NICs**, one WAN and one LAN. The wizard checks the hardware, collects your selections and installs the full firewall after one approval.

```bash
curl -fsSL --retry 5 https://raw.githubusercontent.com/benisai/firewalla/master/install-firewalla-ubuntu.sh -o install-firewalla-ubuntu.sh &&
sudo bash install-firewalla-ubuntu.sh --interactive "${SSH_CONNECTION:-}"
```

Use **y** to install or **c** to customize protection first. Keep console access available during the five-minute network trial. See [defaults and network wiring](INSTALL.md#1-connect-the-ports).

It includes the features through 7F plus tagged interfaces, routed VLANs, inter-LAN access rules, WAN failover, policy-based routing, static routes, DHCP reservations, port forwarding, NAT exceptions, optional dual-stack IPv6 routing, local DNS management (8A–8I), and optional WireGuard and OpenVPN services with per-device routing, a VPN kill switch and WireGuard site-to-site links (9A–9F). The Openwalla dashboard (10A–10P) includes a 12-hour network timeline, system resource gauges, traffic and application usage reports, a searchable security timeline, device detail pages, a logical network map, mobile navigation, and system diagnostics with searchable service logs. The bundled installer starts the wizard by default. Use `--observe` for observation only.
Use `sudo bash install-firewalla-ubuntu.sh --audit` after installation to check the full profile.

## Roadmap

Checked items are implemented. Unchecked items are proposed work or pending verification. The
[verification checklist](standalone/README.md#project-checklist-through-phase-11) tracks live
hardware checks separately. **Phase 11 — production readiness in progress.** See the
[operations guide](standalone/OPERATIONS.md) and [release gates](standalone/README.md#phase-11-release-checklist).
No stable release has been declared.

**Phase 16 verification.** Verify that firewall, DNS and VPN policies apply on each network path.
The [post-15 source audit](CHG-NOTES/upstream-audit-15.md) and [155-component inventory](CHG-NOTES/upstream-inventory-15.csv)
compare both official repositories with the bundled Ubuntu installer. Phases 17–19 are proposals.
The live checks for 7G, 11B, 11C, 11D and 11G remain open.

### Phase 1 — Repository audit

- [x] Original Firewalla architecture
- [x] FireRouter dependencies
- [x] Encipher and cloud dependency identification

### Phase 2 — Ubuntu compatibility

- [x] Ubuntu dependency audit
- [x] Node.js 24 compatibility
- [x] Redis compatibility
- [x] Original dependency bundle testing

### Phase 3 — Standalone foundation

- [x] 3A — FireRouter and FireMain startup
- [x] 3B — WAN, LAN, DHCP, DNS and NAT
- [x] 3C — Firewall policies, device discovery and sensors
- [x] 3D — Local API, authentication and dashboard

### Phase 4 — Monitoring

- [x] 4A — Original installation and startup audit
- [x] 4B — Zeek integration
- [x] 4C — Per-device flows and history
- [x] 4D — Internet health and quality
- [x] 4E — Internet speed tests
- [x] 4F — LAN speed tests
- [x] 4G — Interface monitoring

### Phase 5 — Firewall and device management

- [x] 5A — Firewall hardening and IPv6 protection
- [x] 5B — Device blocking and unblocking
- [x] 5C — Manual quarantine
- [x] 5D — Automatic quarantine
- [x] 5E — Approved device management
- [x] Interactive installer and recovery safeguards
- [x] Dashboard navigation and LAN/WAN access

### Phase 6 — Advanced Firewalla features

- [x] 6A — Ubuntu compatibility and original code reuse
- [x] 6B — FireRouter integration
- [x] 6C — Redis device management
- [x] 6D — Zeek flow processing
- [x] 6E — Ad blocking
- [x] 6F — Per-device DNS policies
- [x] 6G — Ad blocking dashboard
- [x] 6H — Native Firewalla dnsmasq
- [x] 6I — DNS audit logs
- [x] 6J — Custom blocklist subscriptions
- [x] 6K — DNS over HTTPS
- [x] 6L — Family protection and SafeSearch
- [x] 6M — DoH and VPN bypass protection
- [x] 6N — Internet schedules and bedtime
- [x] 6O — [Device groups and shared internet policies](CHG-NOTES/phase-6o-groups.md)
- [x] 6P — [Custom domain, IPv4 and port rules](CHG-NOTES/phase-6p-rules.md)
- [x] 6Q — [Application and category blocking for devices and groups](CHG-NOTES/phase-6q-apps.md)
- [x] 6R — [Smart Queue, QoS and bandwidth limits](CHG-NOTES/phase-6r-qos.md)
- [x] 6S — [Local security alerts and notifications](CHG-NOTES/phase-6s-alerts.md)
- [x] 6T — [Encrypted configuration backup and restore](CHG-NOTES/phase-6t-backup.md)
- [x] 6U — [Regional and country blocking](CHG-NOTES/phase-6u-regions.md)
- [x] 6V — [Device and group data quotas](CHG-NOTES/phase-6v-quotas.md)
- [x] 6W — [Local device identification and fingerprinting](CHG-NOTES/phase-6w-identity.md)
- [x] 6X — [Active Protect and local threat intelligence](CHG-NOTES/phase-6x-protect.md)
- [x] 6X.1 — [Active Protect threat subscriptions](CHG-NOTES/phase-6x1-subscriptions.md)
- [x] 6Y — [Intrusion detection and prevention for outbound TCP scans](CHG-NOTES/phase-6y-intrusion.md)
- [x] 6Z — [Policy management and rule diagnostics](CHG-NOTES/phase-6z-policies.md)

### Phase 7 — System reliability and security

- [x] 7A — [Clean installer and dependency audit through 6Z](CHG-NOTES/phase-7a-installer.md)
- [x] 7B — [Firewall safeguards and Gold dependency audit](CHG-NOTES/phase-7b-security.md) (legacy advisories remain open)
- [x] 7C — [Service watchdog and automatic recovery](CHG-NOTES/phase-7c-watchdog.md)
- [x] 7D — [Database retention and storage management](CHG-NOTES/phase-7d-storage.md)
- [x] 7E — [Automated software updates and rollback](CHG-NOTES/phase-7e-updates.md) · approved local worker packages, automatic on fresh installations
- [x] 7F — [Authentication and administrator management](CHG-NOTES/phase-7f-administrators.md) · individual keys and session revocation
- [x] [Full two-NIC setup wizard](INSTALL.md) — one approval, automated installation and protected startup
- [ ] 7G — [Clean installation and reboot testing](CHG-NOTES/phase-7g-reboot.md) · automated checks implemented, live Ubuntu runs pending
- [x] 7G.1 — [Installer hardening](CHG-NOTES/phase-7g1-installer.md) · resumable setup, threat feed, connectivity checks and completion summary
- [x] 7G.2 — [Openwalla owner password setup and recovery](CHG-NOTES/phase-7g2-password.md)
- [x] 7G.3 — [Change owner password in Settings](CHG-NOTES/phase-7g3-owner-password.md)

### Phase 8 — Advanced networking

- [x] 8A — [802.1Q VLAN interface management](CHG-NOTES/phase-8a-vlans.md)
- [x] 8B — [Routed VLANs, DHCP, DNS and WAN NAT](CHG-NOTES/phase-8b-lans.md)
- [x] 8C — [Network segmentation and inter-VLAN access rules](CHG-NOTES/phase-8c-segments.md)
- [x] 8D — [Multi-WAN and automatic failover](CHG-NOTES/phase-8d-multi-wan.md)
- [x] 8E — [Policy-based routing for devices, groups and VLANs](CHG-NOTES/phase-8e-policy-routing.md)
- [x] 8F — [Static routes and DHCP reservations](CHG-NOTES/phase-8f-addressing.md)
- [x] 8G — [Port forwarding and NAT management](CHG-NOTES/phase-8g-nat.md)
- [x] 8H — [IPv6 routing and firewall support](CHG-NOTES/phase-8h-ipv6.md)
- [x] 8I — [Local DNS records and custom DNS servers](CHG-NOTES/phase-8i-local-dns.md)

### Phase 9 — VPN services

- [x] 9A — [WireGuard server](CHG-NOTES/phase-9a-wireguard-server.md)
- [x] 9B — [WireGuard client](CHG-NOTES/phase-9b-wireguard-client.md)
- [x] 9C — [OpenVPN server and client](CHG-NOTES/phase-9c-openvpn.md)
- [x] 9D — [Per-device VPN routing](CHG-NOTES/phase-9d-vpn-routing.md)
- [x] 9E — [VPN kill switch](CHG-NOTES/phase-9e-vpn-kill-switch.md)
- [x] 9F — [Site-to-site VPN](CHG-NOTES/phase-9f-site-to-site.md)

### Phase 10 — Dashboard and reporting

- [x] 10A — [Openwalla dashboard redesign](CHG-NOTES/phase-10a-dashboard.md)
- [x] 10B — [Historical traffic charts](CHG-NOTES/phase-10b-traffic-history.md)
- [x] 10C — [Application usage reports](CHG-NOTES/phase-10c-app-usage.md)
- [x] 10D — [Security event timeline](CHG-NOTES/phase-10d-security-timeline.md)
- [x] 10E — [Device detail pages](CHG-NOTES/phase-10e-device-details.md)
- [x] 10F — [Network topology map](CHG-NOTES/phase-10f-network-map.md)
- [x] 10G — [Mobile-friendly interface](CHG-NOTES/phase-10g-mobile.md)
- [x] 10H — [System diagnostics and logs](CHG-NOTES/phase-10h-diagnostics.md)
- [x] 10I — [Devices, Network Performance and Notifications redesign](CHG-NOTES/phase-10i-dashboard.md)
- [x] 10J — [Shared dashboard cards, section shortcuts and flow summaries](CHG-NOTES/phase-10j-dashboard.md)
- [x] 10K — [Compact Openwalla dashboard](CHG-NOTES/phase-10k-compact.md)
- [x] 10L — [Compact and Normal interface sizes](CHG-NOTES/phase-10l-interface-size.md)
- [x] 10M — [Adjustable interface size with a 95% Compact default](CHG-NOTES/phase-10m-slider.md)
- [x] 10N — [Geo-Blocking for the firewall, devices and groups](CHG-NOTES/phase-10n-geo.md)
- [x] 10O — [Persistent custom rule statistics and sampled matches](CHG-NOTES/phase-10o-rule-stats.md)
- [x] 10P — [Automatic GeoIP updates and active database status](CHG-NOTES/phase-10p-geoip.md)

[Verify the installed dashboard](CHG-NOTES/phase-10-verification.md) with `bash install-firewalla-ubuntu.sh --check-dashboard` on the Ubuntu router. Use the installer version that matches the dashboard.

### Phase 11 — Production readiness

- [x] 11A — [Performance optimization](CHG-NOTES/phase-11abc-readiness.md)
- [ ] 11B — [Hardware compatibility testing](CHG-NOTES/phase-11abc-readiness.md) · checks implemented, hardware runs pending
- [ ] 11C — [Extended stability testing](CHG-NOTES/phase-11abc-readiness.md) · sampler implemented, extended Ubuntu run pending
- [x] 11D — [Disaster recovery tooling](standalone/OPERATIONS.md#recovery-drill) · live drill pending
- [x] 11E — [Operator documentation](standalone/OPERATIONS.md)
- [x] 11F — [Upstream Firewalla and FireRouter synchronization](standalone/OPERATIONS.md#upstream-review)
- [ ] 11G — [First stable release](standalone/OPERATIONS.md#release-decision) · pending hardware, stability and recovery evidence

### Phase 12 — Firewall coverage and blocked traffic

The [feature review](CHG-NOTES/roadmap-after-10p.md) maps each proposal to the
original Firewalla or FireRouter code and explains what Openwalla already handles.
Phases 12–15 have initial implementations. The [deployment findings](CHG-NOTES/upstream-audit-15.md#findings-that-affect-deployment) document remaining limits.

- [x] 12A — [Sampled blocked traffic by device, destination, direction and matching rule](CHG-NOTES/phase-12a-blocked-traffic.md)
- [x] 12B — [Inbound, outbound and bidirectional IPv4 Geo-Blocking, including port forwards](CHG-NOTES/phase-12b-geo-blocking.md)
- [x] 12C — [IPv6 country data, outbound Geo-Blocking, firewall-wide inbound blocks and rule diagnostics](CHG-NOTES/phase-12c-ipv6-geo.md)
- [x] 12D — [IPv6 destination matching for custom IP, domain, application and category rules](CHG-NOTES/phase-12d-ipv6-destinations.md)
- [x] 12E — [Firewall-wide and network-scoped custom rules with per-rule schedules and expiration](CHG-NOTES/phase-12e-rule-scopes.md)
- [x] 12F — [Inbound exposure view for port forwards, observed connections and UPnP mappings](CHG-NOTES/phase-12f-inbound-exposure.md)

### Phase 13 — Device insights, alerts and family controls

[Upgrade, settings and pending hardware checks](CHG-NOTES/phase-13-device-insights.md)

- [x] 13A — Device names and services from Bonjour and SSDP, plus Wake-on-LAN
- [x] 13B — Device offline and back-online alerts with configurable delays
- [x] 13C — Unusual upload and bandwidth alerts by device
- [x] 13D — Alert exceptions, snooze and automatic expiration
- [x] 13E — Daily application and category time budgets for devices and groups
- [x] 13F — Local requests for extra time with administrator approval and automatic expiry
- [x] 13G — Optional Suricata alerts in the security timeline using locally managed rules

### Phase 14 — DNS and LAN services

- [x] 14A — [Local recursive DNS with Unbound and DNSSEC validation](CHG-NOTES/phase-14a.md)
- [x] 14B — [Local network time service and optional LAN time synchronization enforcement](CHG-NOTES/phase-14b.md)
- [x] 14C — [Selective mDNS discovery across VLANs with separate access rules](CHG-NOTES/phase-14c.md)
- [x] 14D — [IGMP proxy and multicast routing for IPTV](CHG-NOTES/phase-14d.md)
- [x] 14E — [Guest captive portal with expiring access](CHG-NOTES/phase-14e.md)
- [x] 14F — [Optional local RADIUS authentication and device group assignment](CHG-NOTES/phase-14f.md)

### Phase 15 — WAN, interfaces and VPN routing

- [x] 15A — [Public address changes and double NAT diagnostics](CHG-NOTES/phase-15a.md)
- [x] 15B — [PPPoE overlay for main LAN IPv4 on an existing management uplink](CHG-NOTES/phase-15b.md)
- [x] 15C — [Weighted two-WAN routing for main LAN IPv4 alongside failover](CHG-NOTES/phase-15c.md)
- [x] 15D — [LAN bridges and link aggregation on compatible hardware](CHG-NOTES/phase-15d.md)
- [x] 15E — [VPN routing and DNS selection by VLAN with IPv6 and kill switch checks](CHG-NOTES/phase-15e.md)
- [x] 15F — [Three concurrent VLAN WireGuard profiles with explicit failover](CHG-NOTES/phase-15f.md)

### Phase 16 — Enforcement and recovery

Start with the [deployment findings and closure tests](CHG-NOTES/upstream-audit-15.md#findings-that-affect-deployment). Keep an isolated console and the previous installer available for live testing. Checkmarks track implementation. [Live verification](standalone/README.md#phase-16--enforcement-and-recovery) remains open for all four items.

- [x] 16A — [Compare live firewall rules, routes, DNS paths and kill switches against configured policy on the primary LAN, VLANs, guest, bridge, bond and VPN. Test both IP families and reconnects.](CHG-NOTES/phase-16a.md)
- [x] 16B — [Add versioned network and optional service backup, restore preview, interface remapping and a separate secret recovery procedure. Prepare for the 11D replacement-router drill.](CHG-NOTES/phase-16b.md)
- [x] 16C — [Verify optional service health, startup order, upgrade and rollback. Include package and unit changes, dependency provenance and the pinned legacy bundle review.](CHG-NOTES/phase-16c.md)
- [x] 16D — [Add optional local HTTPS, management source restrictions, secure session handling and a tested recovery path. Keep HTTP available for existing lab setups.](CHG-NOTES/phase-16d.md)

### Phase 17 — Local policy, DNS and visibility

- [ ] 17A — Record administrator actions with redacted before-and-after changes. Explain conflicting rules and show simulated decisions alongside observed matches.
- [ ] 17B — Trace effective DNS per device and network. Detect forwarding loops and test split DNS, encrypted upstreams, family filtering and tunnel overrides.
- [ ] 17C — Add offline ASN attribution, local anomaly evidence, feed freshness and review of aging automatic blocks.
- [ ] 17D — Improve identity across networks, household assignments, inherited policies, shared time budgets and revocable exceptions.
- [ ] 17E — Add per-network capture coverage, deduplication, app evidence, long-term aggregates and export with explicit retention limits.

### Phase 18 — Network and VPN coverage

- [ ] 18A — Support static and PPPoE-first WAN setup, rollback and per-uplink DNS, address and health checks. Validate policy routing during failover.
- [ ] 18B — Integrate bridges and bonds with VLANs, DHCP options, reservations, IPv6 delegation, exposure reporting and per-network controls.
- [ ] 18C — Extend selective discovery, multicast, guest session revocation and local RADIUS identities across multiple networks.
- [ ] 18D — Unify device, group and VLAN VPN selection. Verify tunnel egress, DNS and failover across WireGuard and OpenVPN profiles.
- [ ] 18E — Evaluate optional Linux Wi-Fi uplink and AP management on compatible hardware, including rollback after association failure.

### Phase 19 — Client compatibility and release evidence

- [ ] 19A — Compare Android and dashboard capabilities against the local API. Test administration, LAN services, VPN, blocked traffic, exposure, budgets and offline behavior.
- [ ] 19B — Benchmark forwarding, latency, capture losses, database growth and resource use with protection enabled. Record hardware and version metadata for 11B and 11C.
- [ ] 19C — Run clean install, reboot, interrupted safeguard, upgrade and recovery on one pinned candidate. Attach results to 7G and Phase 11 before deciding on 11G.

---

# Upstream Firewalla documentation

The original project links and appliance images below refer to the upstream project.
For the Ubuntu installer use the [standalone instructions](standalone/README.md).

## Firewalla
* Support https://help.firewalla.com (email help@firewalla.com)
* Stable Branch: release_6_0 
* Beta Branch: beta_6_0
* Alpha Branch: beta_7_0
* Unstable Branch: master

## Software Image
### Firewalla Gold
* https://drive.google.com/file/d/1-oOo5aUUH-QrPYjFE-mm1Fvf22XENpWF/view?usp=sharing
  * md5: eb64d196a7a9f9d80f6fd914334aea46
* Flash image to a USB drive, insert to the Gold USB slot and power up Gold
  * Guide: https://help.firewalla.com/hc/en-us/articles/360048626153
* You can order Firewalla Gold at https://firewalla.com

### Firewalla Purple
* https://drive.google.com/file/d/13XVoSh5YoTWE7h7XINcBUf-To7DeV66w/view?usp=sharing
  * md5: bf9aa4c7f3d07e2bf5bec2dc361dd6c2
* Flash image to micro sd card, put into Firewalla Purple
  * Guide: https://help.firewalla.com/hc/en-us/articles/4407636001555-Resetting-Firewalla-Purple#h_01FGJZDHFVJAZ93W64KMERS22R
* You can order Firewalla Purple at https://firewalla.com

### Firewalla Blue Plus
* https://drive.google.com/file/d/1yXvOkRCz1g1heAd0lnEdF8VEfqy6Xivx/view?usp=sharing
  * sha256sum: b1bc7b49bb34b7cd96fa81e441357a12537ae9202bdd28a92a1375a190bb4fed
* Flash image to micro sd card, and put into Firewalla Blue Plus
  * Guide: https://help.firewalla.com/hc/en-us/articles/115004796633-Tutorial-Flashing-Image
* You can order Firewalla Blue Plus at https://firewalla.com

### Firewalla Blue
* https://github.com/firewalla/firewalla/releases/download/v1.963/firewalla.blue.stable.0.28.img.gz
  * sha256sum: 98e7110c26a9ff4b14eb2edb43aeffbcd1c058baef801d53799d64912202204b
* Flash image to micro sd card, and put into Firewalla Blue
  * Guide: https://help.firewalla.com/hc/en-us/articles/115004796633-Tutorial-Flashing-Image
* You can order Firewalla Blue at https://firewalla.com
### Firewalla Red
* https://github.com/firewalla/firewalla/releases/download/v1.958/fos.release_6_16.armv7l.img.gz
  * sha256sum: 7425195a1b04ff5fbe11910dc8cd31ceb8af0364e7cf0e5813dadc7ef8063273
* Flash image to micro sd card, and put into Firewalla Red
  * Guide: https://help.firewalla.com/hc/en-us/articles/115004796633-Tutorial-Flashing-Image
* You can order Firewalla Red at https://firewalla.com

## Apps
### iOS App
* App Store (Stable): https://itunes.apple.com/us/app/firewalla/id1180904053
* TestFlight (Beta App): https://testflight.apple.com/join/qtUnSjJp

### Android App
* Google Play (Stable): https://play.google.com/store/apps/details?id=com.firewalla.chancellor&hl=en_US
* Beta App: https://play.google.com/apps/testing/com.firewalla.chancellor

## Web
* https://my.firewalla.com

## Firewalla Box Install Guide
https://firewalla.com/install

## Contributing

* Please submit a pull request for any bugfix or improvement
* Latest development happens on master branch

## Router Compatibility

* For router compatibility, please check out detail information at https://help.firewalla.com/hc/en-us/articles/360009401874-Router-Compatibility


