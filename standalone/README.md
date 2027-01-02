# Ubuntu standalone startup

**[Start here for a fresh two-NIC firewall](../INSTALL.md)**

## Phase 16 — Enforcement and recovery

Use `sudo bash install-firewalla-ubuntu.sh --phase16` on a confirmed Phase 15 router. HTTPS is opt-in. See [setup and console recovery](../CHG-NOTES/phase-16d.md).

- [x] 16A — [Compare live firewall rules, routes, DNS paths and kill switches against configured policy on the primary LAN, VLANs, guest, bridge, bond and VPN. Test both IP families and reconnects.](../CHG-NOTES/phase-16a.md)
- [ ] 16A — Verify primary LAN, VLAN, guest, bridge, bond, both VPN families, DNS resolution, reconnects and cold boot.
- [x] 16B — [Add versioned network and optional service backup, restore preview, interface remapping and a separate secret recovery procedure. Prepare for the 11D replacement-router drill.](../CHG-NOTES/phase-16b.md)
- [ ] 16B — Verify restore on an isolated replacement, deliberately fail one edit, verify rollback, reissue secrets, reboot and record 11D evidence.
- [x] 16C — [Verify optional service health, startup order, upgrade and rollback. Include package and unit changes, dependency provenance and the pinned legacy bundle review.](../CHG-NOTES/phase-16c.md)
- [ ] 16C — Verify listener failure, boot ordering, stale health, interrupted upgrade, restored units, package provenance and full OS snapshot recovery on Ubuntu.
- [x] 16D — [Add optional local HTTPS, management source restrictions, secure session handling and a tested recovery path. Keep HTTP available for existing lab setups.](../CHG-NOTES/phase-16d.md)
- [ ] 16D — Verify HTTPS activation, allowed and excluded clients, session invalidation, reboot and console recovery on Ubuntu.

## Phase 15 — WAN, interfaces and VPN routing

Use `sudo bash install-firewalla-ubuntu.sh --phase15` on a confirmed Phase 14 router. Features start off.
- [x] 15A — [Public address changes and double NAT diagnostics](../CHG-NOTES/phase-15a.md)
- [ ] 15A — Verify direct and nested NAT, failed lookup, change notification and disabling probes on Ubuntu.
- [x] 15B — [PPPoE WAN setup with connectivity checks and rollback](../CHG-NOTES/phase-15b.md)
- [ ] 15B — Verify ISP login, bad password, reconnect, MTU, fallback, SSH reachability and rollback with a real PPPoE concentrator.
- [x] 15C — [Weighted multi-WAN load balancing alongside existing failover](../CHG-NOTES/phase-15c.md)
- [ ] 15C — Verify affinity, relative distribution, both link failures, DNS, policy precedence, stop and reboot with two providers.
- [x] 15D — [LAN bridges and link aggregation on compatible hardware](../CHG-NOTES/phase-15d.md)
- [ ] 15D — Verify carrier and STP, LACP negotiation, bond failover, lease, isolation, management continuity and teardown on four-port hardware.
- [x] 15E — [VPN routing and DNS selection by VLAN with IPv6 and kill switch checks](../CHG-NOTES/phase-15e.md)
- [ ] 15E — Verify boot and tunnel failure captures on IPv4 and IPv6, both DNS modes, policy enforcement, kill switch and recovery.
- [x] 15F — [Multiple active outbound VPN profiles with independent routing and failover](../CHG-NOTES/phase-15f.md)
- [ ] 15F — Verify independent public IPs and DNS on three VLANs, primary loss, failback, both down, restart and packet captures on both IP families.

## Phase 14 — DNS and LAN services

Use `sudo bash install-firewalla-ubuntu.sh --phase14` on a confirmed Phase 13 router. Features start off.
- [x] 14A — [Local recursive DNS with Unbound and DNSSEC validation](../CHG-NOTES/phase-14a.md)
- [ ] 14A — Verify local records, blocked ads, family rules, exempt devices, DNSSEC rejection and reboot on Ubuntu.
- [x] 14B — [Local network time service and optional LAN time synchronization enforcement](../CHG-NOTES/phase-14b.md)
- [ ] 14B — Verify upstream tracking, LAN replies, redirect loss and recovery, WAN isolation and reboot.
- [x] 14C — [Selective mDNS discovery across VLANs with separate access rules](../CHG-NOTES/phase-14c.md)
- [ ] 14C — Verify discovery across the pair, isolation of a third VLAN and denied service connections until explicitly allowed.
- [x] 14D — [IGMP proxy and multicast routing for IPTV](../CHG-NOTES/phase-14d.md)
- [ ] 14D — Verify actual IPTV joins and leaves, source filtering, third-network isolation, audit and reboot.
- [x] 14E — [Guest captive portal with expiring access](../CHG-NOTES/phase-14e.md)
- [ ] 14E — Verify HTTP sign-in, timed disconnect, MAC mismatch, guest isolation, worker outage and cold boot before admitting guests.
- [x] 14F — [Optional local RADIUS authentication and device group assignment](../CHG-NOTES/phase-14f.md)
- [ ] 14F — Verify FreeRADIUS configuration validation, login and group enforcement from a real NAS, wrong credentials, unknown MAC, unavailable policy socket and reboot on Ubuntu.

## Phase 13 — Device insights, alerts and family controls

[Upgrade and verification guide](../CHG-NOTES/phase-13-device-insights.md)

- [x] 13A — Device names and services from Bonjour and SSDP, plus Wake-on-LAN
- [x] 13B — Device offline and back-online alerts with configurable delays
- [x] 13C — Unusual upload and bandwidth alerts by device
- [x] 13D — Alert exceptions, snooze and automatic expiration
- [x] 13E — Daily application and category time budgets for devices and groups
- [x] 13F — Local requests for extra time with administrator approval and automatic expiry
- [x] 13G — Optional Suricata alerts in the security timeline using locally managed rules

- [ ] Validate live Bonjour, SSDP, Wake-on-LAN and delayed alerts on Ubuntu.
- [ ] Test an actual group budget, LAN request, grant expiry and reboot.
- [ ] Measure optional Suricata alongside Zeek and confirm local event delivery.

## Phase 12 — Firewall coverage

- [x] 12A. [Blocked Traffic](../CHG-NOTES/phase-12a-blocked-traffic.md) with local history, device and direction filters, sample limits and collection status.
- [x] 12B. [Bidirectional IPv4 Geo-Blocking](../CHG-NOTES/phase-12b-geo-blocking.md) for WAN services, forwarded destinations and reserved clients.
- [x] 12C. [IPv6 countries and regions](../CHG-NOTES/phase-12c-ipv6-geo.md) with daily updates, outbound device, group and firewall rules, firewall-wide inbound rules, counters and diagnostics.
- [x] 12D. [IPv6 destinations](../CHG-NOTES/phase-12d-ipv6-destinations.md) for IP, hostname, app and category rules, with per-family DNS status and diagnostics.
- [x] 12E. [Rule scopes and timing](../CHG-NOTES/phase-12e-rule-scopes.md) for the firewall, main LAN, routed VLANs, groups and devices.
- [x] 12F. [Inbound exposure](../CHG-NOTES/phase-12f-inbound-exposure.md) under NAT with local flow history and UPnP lease evidence.
- [ ] Verify a real translated LAN connection, local lease visibility and missing capture on Ubuntu. Compare NAT rules before and after refresh.
- [ ] Verify scope isolation, weekly transitions, expiration, forwarded traffic and reboot on an Ubuntu router with a routed VLAN.
- [ ] Verify a real IPv6 rule, unrelated traffic, DNS rotation, stale allows, recovery and reboot on Ubuntu.
- [ ] Verify IPv6 source and destination blocks, DHCPv6 renewal, return traffic, counters and reboot on a routed Ubuntu network.
- [ ] Verify Geo-Blocking against a real WAN and port forward on Ubuntu, including established replies, SSH, VLAN reservations, standby WAN and reboot.
- [ ] Verify real inbound and outbound samples, firewall audit, chain cleanup, API permissions and history after reboot on Ubuntu.

## Project checklist through Phase 11

[Phase 11 release checklist](#phase-11-release-checklist) · [Operations guide](OPERATIONS.md)

See the [full roadmap](../README.md#roadmap). Checked items describe implemented features. The detailed sections below track remaining tests separately.

- [x] Phases 1–3. Audit, Ubuntu dependencies, cloud-independent FireRouter, FireMain, local authentication and dashboard.
- [x] Phase 4. Zeek, device flows, quality and interface monitoring, Ubuntu internet and LAN tests.
- [x] Phase 5. IPv4 routing, host and IPv6 protection, interactive install with rollback, device blocking, quarantine, approvals and dashboard access.
- [x] 6A–6D. Shared Firewalla and FireRouter code, Redis device records and Zeek processing.
- [x] 6E–6J. Ad filtering, device DNS rules, native dnsmasq, logs, statistics and subscriptions.
- [x] 6K–6M. Upstream DoH, adult filtering, SafeSearch and family bypass protection.
- [x] 6N. [Weekly access and bedtime rules](../CHG-NOTES/phase-6n-schedules.md).
- [x] 6O. [Device groups, shared internet pauses and weekly windows](../CHG-NOTES/phase-6o-groups.md).
- [x] 6P. [Custom outbound rules for devices and groups](../CHG-NOTES/phase-6p-rules.md).
- [x] 6Q. [Local application and category blocks](../CHG-NOTES/phase-6q-apps.md).
- [x] 6R. [Smart Queue and device and group bandwidth limits](../CHG-NOTES/phase-6r-qos.md).
- [x] 6S. [Local alerts and dashboard notifications](../CHG-NOTES/phase-6s-alerts.md).
- [x] 6T. [Encrypted configuration backup and restore](../CHG-NOTES/phase-6t-backup.md).
- [x] 6U. [Regional and country blocking](../CHG-NOTES/phase-6u-regions.md).
- [x] 6V. [Device and group data quotas](../CHG-NOTES/phase-6v-quotas.md).
- [x] 6W. [Local device identification and fingerprinting](../CHG-NOTES/phase-6w-identity.md).
- [x] 6X. [Active Protect and local threat intelligence](../CHG-NOTES/phase-6x-protect.md).
- [x] 6Y. [Local intrusion detection and prevention](../CHG-NOTES/phase-6y-intrusion.md).
- [x] 6Z. [Policy management and rule diagnostics](../CHG-NOTES/phase-6z-policies.md).
- [x] 7A. [Clean installer, dependency and service audit](../CHG-NOTES/phase-7a-installer.md).
- [x] 7B. [Firewall and legacy dependency checks](../CHG-NOTES/phase-7b-security.md).
- [x] 7C. [Local service watchdog and bounded recovery](../CHG-NOTES/phase-7c-watchdog.md).
- [x] 7D. [Flow retention, Redis cleanup and storage management](../CHG-NOTES/phase-7d-storage.md).
- [x] 7E. [Local software updates and rollback](../CHG-NOTES/phase-7e-updates.md) with signed feed, administrator queue and Openwalla controls.
- [ ] On an isolated Ubuntu router, verify the timer, a signed upgrade, rejected signature, failed restart, manual rollback and power loss recovery. Check LAN connectivity and settings throughout.
- [x] 7F. [Administrator management](../CHG-NOTES/phase-7f-administrators.md) with owner verification, named keys, session revocation and terminal recovery.
- [ ] Verify --admins, named sign-in after reboot and --reset-owner on an isolated Ubuntu install. Confirm revoked credentials stay invalid and routing continues.
- [x] [Full installation wizard](../CHG-NOTES/full-install.md) with two Ethernet ports, protection presets and one final approval.
- [ ] Verify default and customized profiles on fresh Ubuntu with a real LAN client.
- [x] 7G. [Clean install and reboot checks](../CHG-NOTES/phase-7g-reboot.md) with separate saved and interrupted trial evidence.
- [ ] 7G. Run a fresh Ubuntu installation, reboot after the full countdown, and verify --reboot-check and LAN client access.
- [ ] 7G. Interrupt a separate disposable installation during the countdown and verify --rollback-check, SSH and upstream access.
- [x] 7G.1. [Harden the installer](../CHG-NOTES/phase-7g1-installer.md). Resume selected features, handle unavailable downloads, summarize service and connectivity status.
- [x] 7G.2. [Let owners choose an Openwalla password](../CHG-NOTES/phase-7g2-password.md) and preserve existing logins.
- [x] 7G.3. [Change the owner password in Settings](../CHG-NOTES/phase-7g3-owner-password.md) while preserving named administrators.
- [ ] Verify the new owner password on an Ubuntu router after reboot.
- [ ] 7G.1. Confirm the fresh Ubuntu summary with a delayed AP, retry after interruption, and check both daily feed refreshes.
- [x] 8A. [Tagged LAN interfaces](../CHG-NOTES/phase-8a-vlans.md).
- [x] 8B. [Multiple IPv4 LANs on tagged interfaces](../CHG-NOTES/phase-8b-lans.md).
- [x] 8C. [Network segmentation and inter-LAN access](../CHG-NOTES/phase-8c-segments.md).
- [x] 8D. [Multi-WAN and automatic failover](../CHG-NOTES/phase-8d-multi-wan.md).
- [x] 8E. [Policy-based routing](../CHG-NOTES/phase-8e-policy-routing.md).
- [x] 8F. [Static routes and DHCP reservations](../CHG-NOTES/phase-8f-addressing.md).
- [x] 8G. [Port forwarding and NAT management](../CHG-NOTES/phase-8g-nat.md).
- [x] 8H. [IPv6 routing and firewall support](../CHG-NOTES/phase-8h-ipv6.md).
- [x] 8I. [Local DNS records and custom DNS servers](../CHG-NOTES/phase-8i-local-dns.md).
- [x] 9A. [WireGuard server](../CHG-NOTES/phase-9a-wireguard-server.md).
- [x] 9B. [WireGuard client](../CHG-NOTES/phase-9b-wireguard-client.md).
- [x] 9C. [OpenVPN server and client](../CHG-NOTES/phase-9c-openvpn.md).
- [x] 9D. [Per-device VPN routing](../CHG-NOTES/phase-9d-vpn-routing.md).
- [x] 9E. [VPN kill switch](../CHG-NOTES/phase-9e-vpn-kill-switch.md).
- [x] 9F. [WireGuard site-to-site VPN](../CHG-NOTES/phase-9f-site-to-site.md).
- [ ] Verify two Ubuntu sites, traffic in both directions, prefix isolation, peer outage and reboot recovery.
- [x] 10A. [Openwalla dashboard redesign](../CHG-NOTES/phase-10a-dashboard.md). Upgrade a confirmed router with `sudo bash install-firewalla-ubuntu.sh --dashboard`.
- [x] 10B. [Historical traffic charts](../CHG-NOTES/phase-10b-traffic-history.md) for interfaces and devices with ranked usage.
- [x] 10C. [Application usage reports](../CHG-NOTES/phase-10c-app-usage.md) with local app matching, category and device filters and persistent reports.
- [x] 10D. [Security event timeline](../CHG-NOTES/phase-10d-security-timeline.md) with persistent history, filters and device details.
- [x] 10E. [Device detail pages](../CHG-NOTES/phase-10e-device-details.md) with network identity, controls and device reports.
- [x] 10F. [Network Map](../CHG-NOTES/phase-10f-network-map.md) with WAN, LAN and VLAN branches, device search and detail links.
- [x] 10G. [Mobile interface](../CHG-NOTES/phase-10g-mobile.md) with five quick links, page search, touch controls and responsive tables.
- [x] 10H. [System diagnostics and logs](../CHG-NOTES/phase-10h-diagnostics.md) with service history, health metrics and local JSON export.
- [x] 10I. [Update Openwalla device cards, performance and notifications](../CHG-NOTES/phase-10i-dashboard.md), including current administrator controls.
- [x] 10J. [Extend the Openwalla design to the remaining pages](../CHG-NOTES/phase-10j-dashboard.md) and verify section navigation, administrator access and flow totals.
- [x] 10K. [Compact desktop and mobile layouts](../CHG-NOTES/phase-10k-compact.md) and verify the stylesheet served after dashboard upgrades.
- [x] 10L. [Default to Compact and save the interface size in each browser](../CHG-NOTES/phase-10l-interface-size.md).
- [x] 10M. [Adjust interface size from 85% to 115%](../CHG-NOTES/phase-10m-slider.md) with saved presets and keyboard control.
- [x] 10N. [Manage firewall, device and group geographic blocks](../CHG-NOTES/phase-10n-geo.md) with searchable selection, confirmation and pause controls.
- [x] 10O. [Show persistent packet and byte counters on Rules and Geo-Blocking](../CHG-NOTES/phase-10o-rule-stats.md) with individual and bulk resets.
- [x] 10P. [Check daily for DB-IP releases and activate verified IPv4 country sets](../CHG-NOTES/phase-10p-geoip.md). Display the applied version and unmapped territories.
- [ ] Verify the timer, live country set replacement and reboot persistence on Ubuntu with a newer monthly release.
- [ ] Verify rule statistics against live Ubuntu traffic, policy replacements and reboot.
- [ ] Verify device totals, VPN routing and monitoring on the installed Ubuntu router.
- [x] [Dashboard installer verification](../CHG-NOTES/phase-10-verification.md) compares served assets and checks ten anonymous requests against local FireApi.
- [ ] On Ubuntu, compare Diagnostics with systemctl for FireMain, FireRouter and Zeek. Verify restart counts, link state, log export and history after reboot.
- [ ] On a Pixel and an iPhone, verify login, keyboard and safe-area spacing, rotation, device details, flow cards and rule selection against the live router.
- [ ] On Ubuntu, check both network ports against FireRouter, confirm LAN and VLAN clients appear under their own interface and compare offline clients with Devices.
- [ ] On Ubuntu, compare the Pixel and access point pages with their leases, traffic and alarms. Check a saved offline client and verify controls on a test device.
- [ ] On Ubuntu, compare a test device access change with Alerts and verify the timeline after reboot.
- [ ] Compare a known app on a LAN device against Zeek flows on Ubuntu and check the report after reboot.
- [ ] Verify traffic history across an Ubuntu reboot and compare WAN and routed VLAN totals with live counters.
- [ ] Verify resource gauges and a confirmed reboot on the Ubuntu router during a maintenance window.
- [x] Reported on the dual-NIC Ubuntu host. DHCP, NAT, client internet, device flows and routing after reboot.
- [ ] Validate interrupted and completed fresh installs, recovery, offline restart and repeat upgrades.
- [ ] Exercise IPv6 drops, quarantine and release, dashboard exposure, load, retention and reboot persistence.
- [ ] Verify native filtering, upstream DoH, bypass restrictions and schedules with protected and exempt clients.

## Interactive two-port installation

Use a dedicated Ubuntu Server amd64 host with systemd-networkd, one working DHCPv4
Ethernet uplink behind an existing router and a spare unaddressed Ethernet port
connected to an isolated switch or bridged AP with DHCP off. Keep the console
available. The wizard refuses an active or configured Firewalla router.

Use Ubuntu Server amd64 with Python 3, iproute2, OpenSSL, systemd-resolved,
Ubuntu Universe and internet access for package and source downloads. The
installer checks the full profile before starting the countdown. The optional
phase-specific commands below are for upgrades to older routers.

Download the [single installer](../install-firewalla-ubuntu.sh) and run

```sh
sudo bash install-firewalla-ubuntu.sh --interactive "${SSH_CONNECTION:-}"
```

1. Choose ports by number or name. WAN must match the current default route.
   SSH supplies your administrator IPv4 and port. At a console, enter the remote
   computer's address and SSH port. Reserve that client address upstream.
2. Enter a private LAN gateway, e.g. `192.168.50.1`. Enter accepts `10.10.0.1`.
   The wizard uses /24, DHCP .100–.249 for 24 hours and the selected LAN address
   for gateway and DNS. DNS forwards via Ubuntu's resolver. Choose a gateway
   outside the pool and a subnet separate from existing routes.
3. Create and confirm an Openwalla owner password (minimum eight characters). Enter **c** to customize optional settings or **y** to approve once. The installer
   starts observation, monitoring, speed tests and Zeek, then activates protected
   routing and device controls. It also builds the pinned Firewalla DNS service
   and verifies the DoH profiles before network activation. No additional installer flags
   or manual service confirmations are needed.
4. When the 300-second countdown starts, test a **new** SSH login, DHCP, DNS,
   client internet and the [LAN dashboard](DASHBOARD.md#lan-access) on the gateway. With no second
   confirmation, a running, healthy trial automatically becomes permanent.
   Disconnecting SSH, closing the terminal or losing client connectivity alone
   does **not** cancel the trial. Reboot or power cycle before time runs out to revert.

After the countdown, run the following check. After a planned reboot, allow
systemd and Zeek to settle and run `sudo bash install-firewalla-ubuntu.sh --reboot-check`
with the same installer. It checks the boot ID and full profile, including native DNS.
An intentionally stock-only DNS configuration will fail this profile check.

```sh
sudo bash install-firewalla-ubuntu.sh --audit
```

The check does not install packages, change firewall rules or restart services.
The LAN dashboard uses HTTP on port 80. New installs enable Normal ad filtering,
scheduled quality probes, intrusion prevention and approved local updates.
The wizard offers DoH, family policies and automatic quarantine. Configure
bandwidth limits and WAN access separately.
See the [audit and dependency inventory](../CHG-NOTES/phase-7a-installer.md).

WAN HTTPS, DHCP lease counts and client ping replies in the summary are advisory.
An AP taking longer than five minutes cannot by itself trigger a rollback.
See [retry and filter behavior](../INSTALL.md#retry-an-interrupted-installation).

The durable marker is `/etc/firewalla/safeguard-checkpoint`. It is written just
before network activation. The timer runs independently under systemd only
after the service checks pass. Check `sudo journalctl -fu firewalla-trial` after
reconnecting. Successful completion enables routing and hardening at boot and
removes the marker. Startup or final health failure triggers immediate network
rollback. A boot with the marker removes trial network and firewall settings,
disables their boot startup and clears the marker. Ubuntu's original Netplan
files remain in place. The base installation, administrator credential, Zeek,
dashboard and saved data remain. Check `sudo journalctl -b -u firewalla-recover`
and rerun the wizard after reverting.

The saved profile is `/etc/firewalla/network.json`. Changes to subnet, DHCP or
DNS require coordinated updates and renewed approval of the profile and firewall.
Use the console and review [network recovery](NETWORK.md) before making changes.

## Observation-only installation and references

See [Phase 3D dashboard setup and sign-in](DASHBOARD.md). Use `--observe` for observation only. [Phase 3C](POLICIES.md) adds outbound policies and LAN sensors when routing is active. [Phase 3B](NETWORK.md) adds an optional privileged IPv4 router service for a dedicated Ubuntu host.

Phase 3A runs a limited observation profile through the FireRouter and FireMain
entry points. It skips Encipher, Bone, pairing, network setup, policy enforcement,
VPN installation and sensors. It does not protect or route traffic.

FireRouter serves GET /v1/config/interfaces on 127.0.0.1:8837. Local processes
can read interface names, addresses and MACs. Interfaces with addresses are
reported as unassigned. FireMain uses the original network conversion code and
refreshes the Redis DB 0 dashboard snapshot, `firewalla:standalone:network`, every 15 seconds
with a 45-second TTL. A running process alone does not indicate readiness.
Check the snapshot timestamp and logs. Use a local Redis instance reserved for
this installation. The default is 127.0.0.1:6379.

## Single-file Ubuntu installation

On a dual-NIC mini PC, first run `bash install-firewalla-ubuntu.sh --preflight` as your Ubuntu login. This reports local configuration without installing software or changing networking. Identify the default route and SSH interface before choosing ports. Keep the second port disconnected or connected only to an isolated test client. See [two-port setup](NETWORK.md).

The installer leaves your chosen hostname unchanged.

Copy [install-firewalla-ubuntu.sh](../install-firewalla-ubuntu.sh) to a fresh Ubuntu Server
22.04, 24.04, 26.04 or 26.10 amd64 host and run `sudo bash install-firewalla-ubuntu.sh --observe` for a lab without routing. Internet
access is required for Ubuntu packages, the pinned dependencies and Node 24.
Enable Ubuntu Universe for redis-server and redis-tools.
Save the administrator key displayed on first install. The installer starts
the observation services and dashboard. Routing stays off.

From your workstation, run `ssh -N -L 127.0.0.1:8838:127.0.0.1:8838 user@router`
using your Ubuntu login and address. Open http://127.0.0.1:8838/dashboard/.

To refresh the portable file after source changes, run from the repository root.

```sh
bash standalone/install-ubuntu.sh --bundle
bash .standalone/install-firewalla-ubuntu.sh --check
cp .standalone/install-firewalla-ubuntu.sh install-firewalla-ubuntu.sh
```

## Prepare and test

Use Node.js 24, Bash and Git. FireRouter is included in this repository under
./firerouter. Set FIREROUTER_HOME to its absolute
path for a different layout. The first command downloads the pinned Git bundle.
The test uses ephemeral loopback ports and a Redis protocol stub. It requires
at least one addressed non-loopback interface.

```sh
bash standalone/dependencies.sh
NODE_PATH="$PWD/.standalone/$(cat scripts/NODE_MODULES_REVISION.gold)/node_modules" node --test standalone/*.test.js firerouter/test/ubuntu.test.js
```

For a foreground run use separate terminals at the repository root.

```sh
bash standalone/start.sh router
bash standalone/start.sh main
```

## Phase 3 checklist

- [x] Fetch pinned dependencies without changing global Node settings.
- [x] Provide opt-in entry points, staging and unprivileged systemd units.
- [x] Discover interfaces without applying the Gold network defaults.
- [x] Test loopback exchange, delayed router startup and Redis command generation on Node 24.
- [ ] Verify systemd, Redis snapshot refresh and offline restart on Ubuntu amd64.
- [x] Render FireRouter WAN/LAN profiles for DHCP or static WAN and private IPv4 LAN.
- [x] Share FireRouter DHCP options, DNS template and source NAT rule generation.
- [x] Stage opt-in networking with a 120-second confirmation window and rollback.
- [x] Test profile validation, role reporting, forwarding order and rollback using simulated commands.
- [ ] Verify Netplan restoration, actual DHCP leases, DNS, NAT and timeout on a two-NIC Ubuntu VM.
- [x] Share FireMain policy ordering, disabled flags and iptables rule construction.
- [x] Compile and validate scoped outbound IPv4 policies with a dedicated chain and explicit reload.
- [x] Merge DHCP leases and passive neighbor records, report link counters and policy status.
- [x] Test staged service startup, policy validation and device aging without cloud clients.
- [ ] Verify actual iptables-restore, MAC matches, DHCP lease permissions and sensor values on Ubuntu.
- [ ] Evaluate nested tags and wildcard domain policies separately.
- [ ] Verify actual packet filtering, reboot recovery and absence of vendor traffic.

- [x] Start FireApi locally without pairing, cloud clients or external assets.
- [x] Add local administrator credentials, session expiry, login throttling and logout.
- [x] Expose authenticated device, network and traffic counter APIs.
- [x] Display interfaces and devices, edit aliases and preview downloadable policies.
- [x] Test API authorization, stale snapshots and a mobile-sized Chrome session.
- [ ] Verify systemd credentials, aliases and live Redis data on Ubuntu.

## Ubuntu installer checklist

- [x] Package both modified checkouts in one transferable script.
- [x] Add package installation, pinned dependencies and private Node 24.
- [x] Provision the administrator key and systemd services without enabling routing.
- [x] Add readiness checks, application rollback and credential preservation.
- [x] Verify bundle integrity checks and run packaged service tests on macOS.
- [x] Check installer package availability and Redis service naming for Ubuntu 26.04 amd64.
- [x] Verify Ubuntu 26.10 amd64 package availability and installer release detection.
- [ ] Test first install, repeat install, rollback and reboot on Ubuntu 26.04 and 26.10 amd64.

## Phase 4B — optional passive Zeek capture

- [x] Check Zeek 8.0 core package availability for Ubuntu amd64 and scope APT trust to the download.
- [x] Bundle five original Firewalla hooks and a standalone JSON policy without Encipher or ZSSIDS.
- [x] Add single-interface selection, offline DNS replay, heartbeat readiness and dashboard status.
- [x] Limit memory and log retention. Keep routing disabled and preserve the administrator key.
- [x] Check installer integrity and run 25 tests on macOS.
- [ ] On Ubuntu, verify package installation, replay, live conn/DNS/HTTP/TLS logs and heartbeat after reboot.
- [ ] Check CPU, RAM, rotation, repeat installation and failed-interface recovery on the 2-core VM.

See the [Phase 4B change note](../CHG-NOTES/2026-12-28-phase-4B-zeek.md) for installation and diagnostics.

## Phase 4C — recent flows by device

- [x] Read Zeek connection, long connection, DNS, HTTP and TLS JSON logs locally.
- [x] Share FlowTool endpoint and byte calculations. Merge cumulative records by UID.
- [x] Match LAN clients by interface, IPv4 and MAC. Show the firewall's own traffic separately.
- [x] Protect the flow snapshot and authenticated API. Add device selection and traffic totals.
- [x] Extend the installer, startup replay and automated tests. All 30 tests passed on macOS.
- [x] Reproduce offline DNS log rotation and verify the fix with a real Zeek 9.0.2 replay on macOS.
- [x] Confirm Ubuntu Zeek startup, heartbeat, live logs and runtime flow snapshot on one NIC.
- [x] Store up to 500,000 device and firewall records locally for 24 hours, including across restarts.
- [x] Test firewall IP matching, LAN MAC checks, history expiry, reopening SQLite and mobile pagination (32 tests).
- [x] Confirm the upgraded VM shows flows. Verify 500,000-row retention and access through page 5,000 locally.
- [ ] Confirm saved history after a VM restart.
- [ ] With an active LAN, verify two clients, direction, long connections and rotation under load.

See the [Phase 4C change note](../CHG-NOTES/2026-12-28-phase-4C-flows.md) for limits and VM checks.
## Phase 4D — Internet quality

- [x] Reuse NetworkMonitorSensor ping parsing and latency statistics in a separate standalone worker.
- [x] Add authenticated target selection, scheduling, pause and 24-hour Redis history.
- [x] Show latency, packet loss, response time variation and quality events on the dashboard.
- [x] Bundle iputils-ping installation and check the monitor heartbeat during startup.
- [ ] Verify live ping permissions, sample timing and charts on Ubuntu.
- [x] Add interface-specific Ubuntu ping and DNS monitoring with routing checks.

See the [monitoring change note](../CHG-NOTES/2026-12-28-phase-4D-quality.md).

## Phase 4E — Internet speed tests

- [x] Share Firewalla's result conversion, history parsing and 48-test daily limit.
- [x] Add authenticated manual tests, progress, download and upload Mbps, HTTPS latency and local history.
- [x] Package the separate speed worker and check its Redis heartbeat during installation.
- [x] Verify the installer and 40 tests on macOS, including Chrome and simulated transfers.
- [ ] Verify live speed results and history on Ubuntu using **Internet speed → Run speed test**.

See the [speed test change note](../CHG-NOTES/2026-12-28-phase-4E-speed.md).

## Phase 4F — Ubuntu-run network tests

- [x] Run Internet speed, LAN speed, ping and DNS from the Ubuntu workers. Use the dashboard only for controls and results.
- [x] Share Firewalla's dig arguments and timing parser. Add DNS response time, failures and a combined **Test now** action.
- [x] Install bind9-dnsutils and iperf3. Remove browser transfers and the temporary port 8839 listener.
- [x] Verify 45 packaged tests, including simulated Ubuntu probe responses and dashboard controls.
- [ ] Confirm live ping and DNS from Ubuntu and run both LAN directions against an iperf3 peer.

For LAN tests, start `iperf3 -s` on another trusted device on the connected private subnet. Enter that device's IPv4 address in **LAN speed** and click **Run LAN test**. The VM initiates the connections to TCP 5201. No LAN peer is needed for Internet speed, ping or DNS.

See the [Ubuntu tests change note](../CHG-NOTES/2026-12-28-ubuntu-network-tests.md).

## Phase 4G — Interface monitoring and dual-NIC setup

- [x] Collect traffic counters without requiring an active LAN. Reuse LiveStatsPlugin byte rates.
- [x] Store 24 hours of interface throughput and display 5-minute, hourly and daily graphs.
- [x] Isolate monitoring settings and results by interface. Skip probes when the source route cannot be verified.
- [x] Add read-only installer preflight and local service checks.
- [x] Identify enp4s0 as upstream and SSH, enp5s0 as LAN, and confirm AP bridge mode with DHCP off.
- [x] Verify two DHCP leases, NAT counters, both devices and flows, and a Pixel Wi-Fi speed test with mobile data off.
- [ ] Confirm actual traffic rates, source binding and recovery on the mini PC.

See the [Phase 4G change note](../CHG-NOTES/2026-12-28-phase-4G-interfaces.md).

## Phase 5A · Host firewall and IPv6 protection

- [x] Reuse FireRouter input rules and FireMain's Rule builder. Keep existing IPv4 forwarding, policies and NAT.
- [x] Restrict new SSH to the upstream administrator IPv4 and port. Scope DNS and DHCP by interface.
- [x] By default, drop IPv6 forwarding and unsolicited host traffic while retaining WAN IPv6 control traffic.
- [x] Add an isolated kernel check, 180-second trial, second SSH confirmation and boot dependency.
- [x] Verify SSH after reboot, all eight services active, forwarding enabled, AP lease and Pixel internet with cellular off.
- [ ] Exercise timeout recovery, DHCP renewal, direct DNS queries and IPv6 drops separately.

See [trial instructions](NETWORK.md#phase-5a) and [change note](../CHG-NOTES/2026-12-29-phase-5A-firewall.md).

## Phase 5B · Dashboard device controls

- [x] Add authenticated Block internet and Unblock actions, including offline unblock.
- [x] Reuse the existing policy compiler, reload path and FireRouter forwarding chain.
- [x] Keep saved MAC blocks across restarts and preserve root-managed policies.
- [x] Add an opt-in installer update with isolated MAC rule and socket checks.
- [ ] Verify Pixel block, counters, reboot persistence and unblock on Ubuntu.

See [instructions](POLICIES.md#phase-5b) and [change note](../CHG-NOTES/2026-12-29-phase-5B-devices.md).

## Interactive installer checklist

- [x] Collect SSH or console management details, Ethernet roles and a user-selected LAN IP before installation.
- [x] Validate /24, DHCP .100–.249, gateway DNS and collisions. Preview before applying.
- [x] Include all standalone features through 5B, with Zeek, firewall, device controls and startup required.
- [x] Run a single 300-second final trial independent of SSH. Simulate successful save, interrupted boot and startup failure.
- [ ] Test both an interrupted trial and a completed install on a clean Ubuntu host. Verify reboot, firewall, DHCP, DNS, Zeek flows and device blocking.

See the [interactive setup change note](../CHG-NOTES/2026-12-29-interactive-setup.md).

## Phase 5C · Manual device quarantine

- [x] Add access filters, status badges, quarantine confirmation and offline release to the dashboard.
- [x] Preserve independent internet blocks and restore quarantines before opening forwarding.
- [x] Include nftables support checks in the live update and interactive installer.
- [x] Test mobile UI, API authorization, policy persistence and failure handling.
- [ ] Verify both directions on Ubuntu, reboot persistence, release and lease recovery with a test device.

See [device controls](POLICIES.md) and the [change note](../CHG-NOTES/2026-12-29-phase-5C-quarantine.md).

## Phase 5D · Automatic new-device quarantine

- [x] Add an opt-in switch, trust-list confirmation, pending filter and individual approval.
- [x] Block unknown MACs before DHCP. Restore decisions on router startup and keep manual restrictions separate.
- [x] Check the nftables discovery set in the installer and test mobile Chrome, API authorization and persistence.
- [ ] On Ubuntu, connect an unknown MAC, verify no gateway access before approval, approve, renew DHCP and retest after reboot.

See [device controls](POLICIES.md) and the [change note](../CHG-NOTES/2026-12-29-phase-5D-auto-quarantine.md).

## Phase 5E · Approved device management

- [x] List and search approved MACs, including offline devices and saved names.
- [x] Confirm revocation, quarantine immediately and support reapproval with automatic quarantine on or off.
- [x] Extend installer checks, API authorization, mobile Chrome, persistence and failure tests.
- [ ] Verify live revocation, client isolation at the router, reboot persistence and reapproval on Ubuntu.

See [device controls](POLICIES.md) and the [change note](../CHG-NOTES/2026-12-29-phase-5E-approvals.md).

## Dashboard navigation

- [x] Split the overview, devices, network, flows, rules, quality and speed tests into linked pages.
- [x] Add a navigation drawer, pending approval count and paginated device results.
- [x] Test navigation, browser history, search, cross-page drafts, reloading and logout in Chrome.

See [navigation](DASHBOARD.md#navigation) and the [change note](../CHG-NOTES/2026-12-29-dashboard-navigation.md).

## LAN dashboard

- [x] Serve HTTP on the confirmed LAN gateway port 80 with administrator authentication and a scoped firewall rule.
- [x] Support --lan-web upgrades and include the listener in interactive trial checks.
- [x] Test HTTP login, logout, host and origin validation with the packaged API and Chrome.
- [ ] Confirm access from the mini PC LAN, WAN denial and reboot persistence.

See the [LAN access change note](../CHG-NOTES/2026-12-29-lan-dashboard.md).

## WAN dashboard testing

- [x] Default to LAN access with the optional WAN listener stopped.
- [x] Add an authenticated Network switch for any client reaching the private WAN IPv4 address on port 80.
- [x] Test WAN cookie separation, login requirements, switch input validation and Chrome interaction.
- [x] Validate the live LAN address independently of the upstream gateway.
- [x] Restore the WAN switch across reboots and upgrades without a runtime limit.
- [ ] Verify WAN firewall counters and reboot with the switch both on and off on Ubuntu.

See the [WAN access change note](../CHG-NOTES/2026-12-29-wan-web.md).

## Phase 6A — Ubuntu compatibility and original code reuse

For an existing managed installation with all five application services running,
use `sudo bash install-firewalla-ubuntu.sh --foundation`. Sign back in after
the restart. Fresh interactive installs already include these modules.

- [x] Use one Ubuntu profile in both original platform loaders.
- [x] Share 24 SysManager interface queries with the appliance path and reuse local Firewalla helpers.
- [x] Keep explicit WAN, LAN and unassigned roles. Scope device discovery to LAN.
- [x] Share loopback service configuration and Redis connections without loading Bone, Encipher or pairing.
- [x] Check the staged runtime in an isolated network namespace during Ubuntu installation.
- [x] Test five service entry points with loopback TCP only and simulate upgrade rollback.
- [ ] Verify cold boot on Ubuntu with upstream Internet disconnected and check the service journals.
- [ ] Verify appliance-mode integration on original hardware before deploying there.

See the [Phase 6A change note](../CHG-NOTES/phase-6a-ubuntu-foundation.md).

## Phase 6B — FireRouter integration

For a managed Ubuntu installation run `sudo bash install-firewalla-ubuntu.sh --firerouter`.
This also includes Phase 6A. It checks for an identical rendered plan before upgrading
and restarts the five application services. Sign back in afterwards. Fresh interactive
installs include the same components.

- [x] Share the original network configuration validator, routing interface selection and DNS rendering.
- [x] Retain the shared DHCP and MASQUERADE renderers.
- [x] Reuse plugin lookups, NetworkSetup queries, interface roles and physical link readings.
- [x] Use the original WAN selection and ping threshold with local quality probes enabled by the fresh wizard.
- [x] Check the current and proposed plans before replacing files. Test failed upgrade recovery.
- [x] Keep Ubuntu networkd, Netplan, firewall guards, SSH protection and rollback.
- [ ] Confirm lease renewal, DNS, outbound NAT and reboot recovery on the mini PC.
- [ ] Verify the full appliance runtime on its own hardware before deploying those paths.

See the [Phase 6B change note](../CHG-NOTES/phase-6b-firerouter.md).


## Phase 6C — Local Redis device management

Existing managed installations can run `sudo bash install-firewalla-ubuntu.sh --devices`.
This includes 6A and 6B and restarts the application workers. Sign back in after the
upgrade. Fresh interactive installations include the same device store.

- [x] Share HostTool MAC, IPv4 and IPv6 writes, key names, owner checks, merging and expiry settings.
- [x] Index devices in `host:active:mac` and restore timestamps when a device returns.
- [x] Use Host and HostManager address and activity helpers, passive LAN neighbor parsing and a LAN-only ARP fallback.
- [x] Keep aliases, blocks, approvals and quarantine intact. Separate remembered devices from live observations.
- [x] Test Redis save and restart, address takeover, alias clearing, expiry settings and a 512-device history window.
- [ ] Verify Redis persistence, LAN discovery and device controls after a mini PC reboot.

See the [Phase 6C change note](../CHG-NOTES/phase-6c-redis-devices.md).

## Phase 6D — Local Zeek processing and traffic totals

Fresh installs include these changes. Use `sudo bash install-firewalla-ubuntu.sh --flows`
on managed installations. This includes 6A through 6C. Sign back in after the upgrade.

- [x] Share BroDetect counter checks, UDP recovery, DNS limits and long-connection deltas.
- [x] Reuse device-relative byte counts and time buckets for hourly and daily totals.
- [x] Scope DNS hints to the client and prefer direct TLS and HTTP names.
- [x] Backfill existing SQLite data, retain the 500,000-row limit and compare Redis storage.
- [x] Test the dashboard, restart accounting, archive migration and simulated upgrade rollback.
- [ ] Verify live Ubuntu capture on enp5s0, Pixel totals and persistence after reboot.

See the [Phase 6D change note](../CHG-NOTES/phase-6d-zeek-flows.md).

## Phase 6E — LAN DNS ad blocking

Fresh interactive installs default to Normal filtering with a daily refresh timer.
On an existing managed router, run `sudo bash install-firewalla-ubuntu.sh --adblock`
to install and enable HaGeZi Normal, or append `local` for custom rules only.
Reboot once after a successful upgrade to attach the DNS rules. The installer
does not stop routing. Subsequent changes reload dnsmasq without a reboot.

- [x] Share AdblockPlugin list selection, policy switch, file publication and Firewalla domain validation.
- [x] Filter A and AAAA requests through the LAN resolver. Use no Encipher, Bone or Firewalla cloud services.
- [x] Support local block and allow files, cached reapplication and daily Normal updates.
- [x] Validate downloads and staged rules, then restore previous rules on a failed live DNS check.
- [x] Check the full feed, subdomain exceptions and live disable with isolated dnsmasq.
- [ ] Verify attachment after reboot, DNS, DHCP and timer refresh on the Ubuntu router.
- [x] Phase 6F — per-device overrides and DNS bypass controls.
- [x] Phase 6G — dashboard controls and estimated block statistics.

See the [Phase 6E operating instructions](../CHG-NOTES/phase-6e-adblock.md).

## Phase 6F — Device DNS policy

Run `sudo bash install-firewalla-ubuntu.sh --dns-policy` to preserve the current
filter mode and lists. If the LAN resolver already has Phase 6E attached, the
upgrade activates without restarting routing. Otherwise reboot once when prompted.
New interactive installations include the DNS services.

- [x] Share AdblockPlugin's on, off and inherit states, MAC validation, FireRouter profile checks and Firewalla DNS redirect rules.
- [x] Route exempt devices to a separate LAN DNS cache and reject direct access to that listener.
- [x] Redirect routed LAN TCP/UDP 53 by default. Offer a separate port 853 block, initially off.
- [x] Validate both firewall tables, undo failed updates and persist overrides by MAC.
- [x] Probe both DNS paths before and after the interactive setup countdown.
- [ ] Verify live MAC selection, external DNS redirection, quarantine and restart on Ubuntu.

See the [Phase 6F commands and checks](../CHG-NOTES/phase-6f-device-dns.md).

## Phase 6G — Ad Block dashboard

Run `sudo bash install-firewalla-ubuntu.sh --adblock-ui` on a managed router.
Sign back in and select **Ad Block**. The interactive installer includes these controls.

- [x] Add filter selection, device inheritance, DNS protection and optional port 853 controls.
- [x] Browse and search Normal, add and remove custom domains, and allow recent matches.
- [x] Estimate LAN DNS blocks by device and domain with 24-hour and seven-day counts.
- [x] Test authentication, mobile controls, duplicate capture, reset and failed list activation.
- [ ] Verify LAN capture, DNS exceptions, statistics and persistence on the mini PC.
- [x] Compare the public Firewalla dnsmasq fork with Ubuntu's resolver in isolation.

See the [Phase 6G change note](../CHG-NOTES/phase-6g-adblock-dashboard.md).

## Phase 6H — Native DNS block statistics

Interactive setup builds and activates native DNS. Older routers can upgrade with
`sudo bash install-firewalla-ubuntu.sh --native-dns`. Use `--stock-dns` to return to Ubuntu DNS after disabling family protection.

- [x] Verify the Firewalla source archive and build a separate DNS-only executable.
- [x] Sync active block and allow rules to private Redis and test native UDP and TCP ACL records before redirecting filtered clients.
- [x] Retain per-device exemptions, Ubuntu DHCP, stock fallback and separate dashboard totals.
- [x] Test the fork in isolation, snapshot replay, reset, and staged 6G upgrade.
- [x] Test missing flow dependencies and rollback from a staged 6B installation.
- [ ] Verify Ubuntu build, client attribution, service failure recovery, rollback and reboot on the mini PC.

See the [Phase 6H change note](../CHG-NOTES/phase-6h-native-dns.md).

## Phase 6I — DNS Logs

Older routers can add logging with `sudo bash install-firewalla-ubuntu.sh --native-dns`.
This builds the pinned Firewalla fork, installs dashboard controls and starts native logging.

- [x] Share Firewalla's DNS ACL parser, label mapping and Redis key generation with the standalone resolver.
- [x] Save local decisions with device, time, domain, source IP and Ad Block reason.
- [x] Filter, search, page, block, allow, clear and set retention from DNS Logs.
- [x] Check Redis expiry, duplicate imports, rollback, authentication, mobile layout and a staged Phase 6H upgrade.
- [ ] Verify Pixel queries through port 53, exceptions, reboot persistence and history clearing on Ubuntu.

See the [Phase 6I change note](../CHG-NOTES/phase-6i-dns-logs.md).

## Phase 6J — Blocklist subscriptions

On a managed Phase 6I router, run `sudo bash install-firewalla-ubuntu.sh --adblock-ui`.
Use `--native-dns` instead to build or reinstall the Firewalla resolver as well.

- [x] Reuse AdblockPlugin list selection, atomic publication and the existing daily timer.
- [x] Add, browse, refresh, pause, resume and remove public HTTPS lists in the dashboard.
- [x] Merge enabled feeds with local rules and optional Normal filtering. Preserve allow exceptions.
- [x] Reject nonpublic destinations, redirects, unsupported rules and oversized downloads.
- [x] Exercise partial update failures, DNS rollback, browser controls and staged upgrade from 6I.
- [ ] Verify daily timer execution, failed feed recovery and client DNS on the Ubuntu router.

See the [Phase 6J change note](../CHG-NOTES/phase-6j-subscriptions.md).

## Phase 6K — DNS over HTTPS

Interactive setup installs DoH support with encryption initially off.
On an older managed router run `sudo bash install-firewalla-ubuntu.sh --doh`.
Reboot once after that upgrade, then select **Network → DNS over HTTPS**.

- [x] Share Firewalla's stamp validation, provider catalog, TOML template and renderer.
- [x] Pin the repository's architecture-specific DNSCrypt proxy and check each provider configuration during installation.
- [x] Route filtered and exempt LAN lookups through the selected proxy with no plaintext fallback.
- [x] Preserve DHCP, native ad blocking, subscriptions, DNS Logs and the configured upstream for Off.
- [x] Test dashboard controls, boot selection, failed changes, DNS outage and the 6J upgrade path.
- [ ] Verify the Linux proxy, LAN client traffic and reboot on the Ubuntu mini PC.

See the [Phase 6K change note](../CHG-NOTES/phase-6k-doh.md).

### Phase 6L — Family protection

- [x] Package Firewalla search mappings, shared policy helpers and native DNS support with `--family`.
- [x] Set independent adult filtering and SafeSearch defaults with per-MAC overrides.
- [x] Refresh validated local data and distinguish family decisions from ad hits in DNS Logs.
- [x] Test the dashboard, simulated upgrade, native DNS configurations and sample DNS answers.
- [ ] On Ubuntu, compare protected and exempt clients, verify refresh and persistence after reboot.

See the [Phase 6L change note](../CHG-NOTES/phase-6l-family.md).

### Phase 6M — Family bypass protection

- [x] Apply DoH endpoint and common VPN restrictions to devices with either family feature enabled.
- [x] Reuse Firewalla DNSCrypt stamps, firewall rules, native Redis matching and DNS audit records.
- [x] Add a validated bypass feed, local fallback, dashboard status and separate DNS log labels.
- [x] Verify native DNS responses, simulated 6L upgrade, MAC exemptions and packaged tests.
- [ ] Verify live Ubuntu forwarding counters, exempt clients, upstream DoH and reboot persistence.

See the [Phase 6M change note](../CHG-NOTES/phase-6m-bypass.md).

### Phase 6N — Scheduled internet and bedtime

- [x] Save per-device weekly windows, time zones, overnight rules and exceptions in Devices.
- [x] Restore on router startup and check each minute under the existing policy lock.
- [x] Keep manual blocks and quarantine in force and preserve the manual policy file.
- [x] Test DST, boundaries, rollback, API access, browser editing and simulated 6M upgrade.
- [ ] Test live transitions, active traffic and reboot during bedtime on the Ubuntu mini PC.

See [Phase 6N](../CHG-NOTES/phase-6n-schedules.md).

### Phase 6O — Device groups and shared policies

- [x] Reuse tag records, MAC validation, scheduling, firewall compilation and the authenticated device service.
- [x] Manage groups, search members, pause internet and set shared weekly hours from the dashboard.
- [x] Keep individual restrictions and other groups active on resume or deletion.
- [x] Test mobile editing, API authorization, overlap, offline membership and the simulated 6N upgrade.
- [ ] Verify a group without individual schedules, membership changes during bedtime, counters and reboot on Ubuntu.

See [Phase 6O](../CHG-NOTES/phase-6o-groups.md).

### Phase 6P — Custom outbound rules

- [x] Add, edit, disable, enable and delete scoped rules from the authenticated Rules page.
- [x] Support exact hostnames, IPv4 addresses, canonical CIDR networks, destination ports and ranges.
- [x] Reuse Firewalla policy ordering, MAC rules and bounded DNS lookups with local refresh.
- [x] Test scope changes, pauses, exceptions, DNS failures, API access, mobile editing and simulated upgrade.
- [ ] Confirm live Ubuntu counters, DNS rotation, selected and exempt clients, and reboot persistence.

See [Phase 6P](../CHG-NOTES/phase-6p-rules.md).

### Phase 6Q — Application and category blocking

- [x] Package a local catalog for streaming, social media, gaming, messaging and shopping.
- [x] Reuse CategoryMatcher, AppTimeUsageSensor definitions, PolicyCore, Zeek and router DNS.
- [x] Manage device and group blocks, display address coverage and retain existing exceptions.
- [x] Test mobile editing, scope changes, offline behavior, loopback DNS and simulated 6P upgrade.
- [ ] Compare protected and exempt Ubuntu clients, check for shared-IP side effects and verify reboot recovery.

See [Phase 6Q](../CHG-NOTES/phase-6q-apps.md).

### Phase 6R — Smart Queue, QoS and bandwidth limits

- [x] Reuse Firewalla HTB class creation, priority levels, upload mask, burst and quantum calculations.
- [x] Add an opt-in Smart Queue page for upload and download rates, group caps and device overrides.
- [x] Persist settings, update group membership, protect existing queues and handle apply failures.
- [x] Test plans, authorization, browser editing, rollback, startup failure and simulated 6Q upgrade.
- [ ] Run the isolated Linux check and verify throughput, priority under load, group sharing and reboot on Ubuntu.

See [Phase 6R](../CHG-NOTES/phase-6r-qos.md).

### Phase 6S — Local alerts and notifications

- [x] Share the appliance alarm constructor and quarantine comparison with the standalone collector.
- [x] Detect new devices, pending approvals, quarantine changes and device internet blocks or unblocks.
- [x] Alert on sustained FireMain and Zeek monitoring failures and recovery.
- [x] Store the last 500 notifications locally with read state and a persistent discovery baseline.
- [x] Provide a signed-in inbox, unread badge, banner and read controls on desktop and mobile.
- [x] Include in fresh installs and the `--alerts` upgrade.
- [ ] Check new device alerts and retained read state after a reboot on Ubuntu.

See [Phase 6S](../CHG-NOTES/phase-6s-alerts.md).

### Phase 6T — Configuration backup and restore

- [x] Add `--backup [FILE]`, `--verify-backup FILE` and `--restore FILE` to the Ubuntu installer.
- [x] Encrypt local settings, authenticate before parsing and reject invalid profiles.
- [x] Preserve the destination's network, hardening, credentials and management access settings.
- [x] Require confirmation, save a recovery file and reverse changes on a handled failure.
- [x] Test encryption, damaged backups, role mapping, restoration and rollback with simulated services.
- [ ] Verify on Ubuntu using a disposable router or console access, including reboot and DNS tests.

See [backup and recovery instructions](../CHG-NOTES/phase-6t-backup.md).

### Phase 6U — Regional and country blocking

- [x] Use Firewalla country labels and show the applied IPv4 release in Rules and Geo-Blocking.
- [x] Select a country, territory or region for an individual LAN device or group.
- [x] Share address sets, follow policy precedence and preserve installed sets on failed changes.
- [x] Include ipset and an isolated kernel test in fresh installs and `--regions` upgrades.
- [x] Test data coverage, device exceptions, inactive groups, rollback and dashboard editing.
- [ ] Verify real packet counters, group membership changes and reboot persistence on Ubuntu.

See [Phase 6U](../CHG-NOTES/phase-6u-regions.md).

### Phase 6V — Data usage limits and quotas

- [x] Store daily Zeek upload and download deltas by LAN MAC independently of flow retention.
- [x] Support daily, Monday-based weekly and calendar-month quotas in router local time.
- [x] Share one allowance across current group members and apply overlapping device limits.
- [x] Show progress, reset time and local threshold alerts. Reconcile without an open browser.
- [x] Preserve other blocks at rollover and include quota settings in configuration backups.
- [x] Verify the packaged dashboard, policy tests and simulated 6U upgrade.
- [ ] Verify live LAN capture, pause, group totals and reset on Ubuntu.

See [Phase 6V](../CHG-NOTES/phase-6v-quotas.md).

### Phase 6W — Device identification and fingerprinting

- [x] Share Firewalla's hostname matching, private MAC check, vendor parser and client voting logic.
- [x] Correlate passive Zeek DHCP and HTTP evidence with current LAN device assignments.
- [x] Retain reduced client evidence for up to seven days and flag conflicting observations.
- [x] Add searchable identity summaries and details to Devices. Preserve administrator names.
- [x] Include the offline vendor database dependency in fresh installs and `--identify` upgrades.
- [ ] Verify vendor lookup and live client observations on Ubuntu with the Pixel and GL-AR300M.

See [Phase 6W](../CHG-NOTES/phase-6w-identity.md).

### Phase 6X — Active Protect

- [x] 6X.1. Manage [hourly or daily IP subscriptions](../CHG-NOTES/phase-6x1-subscriptions.md) and migrate IPsum.
- [ ] Verify scheduled downloads and live rule expiry across an Ubuntu reboot.

- [x] Package monitor, block and off modes in fresh installs and `--protect` upgrades.
- [x] Apply validated local IPv4 indicators and exact domain resolutions to LAN forwarding.
- [x] Report LAN Zeek matches and DNS failure bursts in Alerts with persistent suppression.
- [x] Back up the threat list and mode without cached DNS results.
- [ ] Verify live matches, rule counters, DNS refresh, disable and reboot on Ubuntu.

See [Phase 6X](../CHG-NOTES/phase-6x-protect.md).

### Phase 6Y — Intrusion detection and prevention

- [x] Separate failed TCP handshakes from traffic history and quota accounting.
- [x] Detect outbound port and address scans using LAN Zeek evidence and current device assignments.
- [x] Show local alerts and temporary rules. Default to prevention on fresh installs and offer monitor-only mode.
- [x] Install on fresh systems and via `--intrusion`. Include mode in backups.
- [x] Test packaged code, dashboard controls, expiry and simulated upgrade from 6X.
- [ ] Verify LAN capture, kernel time match, rule counters and expiry on the Ubuntu router.

See [Phase 6Y](../CHG-NOTES/phase-6y-intrusion.md).

### Phase 6Z — Policy management and rule diagnostics

- [x] Show rule identifiers and support search, filtering and bulk enable, disable or delete.
- [x] Share policy ordering, destination expansion and port matching with the local checker.
- [x] Report the first match, lower-priority matches and missing address mappings.
- [x] Include the checker in clean installs and `--policies` upgrades.
- [x] Test packaged components, authenticated dashboard controls and a simulated upgrade from 6Y.
- [ ] Compare the results with installed Ubuntu forwarding rules using a test device.

See [Phase 6Z](../CHG-NOTES/phase-6z-policies.md).


### Phase 7A — Clean install and dependency audit

- [x] Check packaged entry points, dashboard assets, shared modules and Zeek hooks.
- [x] Verify pinned Linux binaries, DNS source, Zeek key and Gold dependency revision.
- [x] Exercise the isolated runtime and ensure no Firewalla cloud bootstrap is loaded.
- [x] Install and activate native DNS, stage DoH and require Smart Queue kernel checks.
- [x] Check LAN capture, native DNS audit data, firewall hooks, NAT, timers and dashboard authentication before and after the 300-second window.
- [x] Test interruption, failed preparation and final health-check rollback with simulated host services.
- [ ] Phase 7G. Run the clean install, power-loss recovery, client and reboot tests on Ubuntu.

See [Phase 7A](../CHG-NOTES/phase-7a-installer.md).

### Phase 7B — Firewall and dependency checks

Run `sudo bash install-firewalla-ubuntu.sh --security` on a confirmed full router.
This reads current state without applying rules or restarting services. The broader
`--audit` includes these checks. A failure exits nonzero at the first mismatch.

- [x] Keep Node.js 24 and the original Gold revision. Verify package contents before first load.
- [x] Check approved SSH, host and transit guards, device policy order, NAT and DNS hooks.
- [x] Check administrator digest permissions, HTTP bindings, local Redis and worker privileges.
- [x] Add systemd worker restrictions to fresh installs and run live checks at both trial boundaries.
- [ ] Review the [remaining legacy advisories](../CHG-NOTES/phase-7b-security.md) with each upstream update.
- [ ] Run both checks before and after a physical Ubuntu reboot. Verify LAN connectivity and WAN access settings.

### Phase 7C — Local watchdog

Fresh interactive installs enable the timer after the 300-second trial passes.
On an existing confirmed router, run the following with the latest installer.

```sh
sudo bash install-firewalla-ubuntu.sh --watchdog
sudo bash install-firewalla-ubuntu.sh --security
sudo cat /run/firewalla-watchdog/status.json
sudo journalctl -u firewalla-watchdog.service -n 20 --no-pager
```

- [x] Check worker states, FireRouter responses, API authentication, the Redis snapshot TTL and Zeek health every minute.
- [x] Limit automatic recovery to enabled app workers and Zeek after three consecutive misses.
- [x] Suppress recovery during setup, critical dependency failures and intentional stops.
- [x] Warn on known duplicate LAN DNS returns while checking all required rules.
- [ ] Verify the timer and first report on Ubuntu, reboot persistence and recovery in a disposable lab.

To pause checks for maintenance use `sudo systemctl disable --now firewalla-watchdog.timer`.
Resume with `sudo systemctl enable --now firewalla-watchdog.timer`.

### Phase 7D — Database retention and storage management

Run `sudo bash install-firewalla-ubuntu.sh --storage` on a managed Phase 6Z or
newer router. Sign back in and open [Storage](DASHBOARD.md#storage). Fresh
interactive installations include the same controls.

- [x] Preserve 24 hours and 500,000 flow records by default. Save limits in SQLite.
- [x] Keep quota accounting, traffic summaries and DNS settings separate.
- [x] Share Firewalla's Redis score expiry logic and run hourly maintenance.
- [x] Show disk space, Redis memory, flow rows, reusable pages and alert count.
- [x] Test SQLite migration, age and row limits, page 5,000 and manual compaction.
- [x] Simulate a 7C upgrade and file rollback after API restart failure.
- [ ] Verify limits after reboot, hourly cleanup and disk usage under sustained traffic on Ubuntu.

### Phase 8A — VLAN management

On a confirmed router with device controls and Phase 6Z or later, use
`sudo bash install-firewalla-ubuntu.sh --vlans`. The installer tests a
temporary tagged interface in a private Linux network namespace before
upgrading. The current bundle also includes 8B and restarts the router, main and API workers. Sign in again and open [VLANs](DASHBOARD.md#vlans).
Fresh interactive installs include the same check and start with no VLANs.

- [x] Share FireRouter's VLAN creation arguments and ID validation.
- [x] Manage unnumbered tagged interfaces on the confirmed LAN only.
- [x] Verify ownership and reject stale changes. Roll back link operations on errors.
- [x] Save settings, restore on router startup and verify saved links during `--audit`.
- [ ] Verify tagged traffic, link counters, carrier status and reboot on the physical router.

### Phase 8B — Multiple LAN networks

Run `sudo bash install-firewalla-ubuntu.sh --lans` on an existing confirmed
router with device controls. The current `--vlans` option runs the same upgrade.
New interactive installs include 8B. No VLAN is created automatically.

- [x] Keep existing tags unnumbered until routing is selected.
- [x] Validate private /24 gateways, DHCP ranges and route overlap before enabling IPv4.
- [x] Render separate dnsmasq configurations, lease files and gateway DNS for each LAN.
- [x] Check host and forwarding guards, WAN NAT, device policy order and return traffic.
- [x] Include managed LANs in interface, lease and neighbor discovery.
- [x] Test browser editing, independent DNS configurations, rollback and repeated installation.
- [ ] Confirm two tagged clients receive the right leases, resolve DNS and reach the WAN on Ubuntu.
- [ ] Verify main LAN connectivity, default isolation, cleanup and reboot restoration.

See [VLAN setup](DASHBOARD.md#vlans) for the first client test.

### Phase 8C — Network segmentation

Run `sudo bash install-firewalla-ubuntu.sh --segments` on a confirmed 6Z or
later router with device controls. This includes 8A and 8B. The interactive
installer and the VLAN upgrade options include 8C. Sign back in and open
[VLANs → Inter-LAN access](DASHBOARD.md#inter-lan-access).

- [x] Preserve isolation on upgrade. Allow only explicitly selected routed IPv4 connections and replies.
- [x] Bind rules to both interfaces and subnets, with device policies checked before accepting the original direction.
- [x] Apply and revoke rules without restarting routing. Roll back failed saves and restore rules when both networks are ready.
- [x] Check rule presence and policy order in the firewall audit.
- [ ] Verify TCP, UDP and ping between two physical VLAN clients in each direction, including revocation and reboot.
- [ ] Confirm WAN, DHCP, DNS and management access remain unchanged. Run `sudo bash install-firewalla-ubuntu.sh --security`.

### Phase 8D — Multi-WAN and automatic failover

Run `sudo bash install-firewalla-ubuntu.sh --multi-wan` on a confirmed 6Z
or later router with device controls. The interactive installer also includes
this feature. See [Network → WAN failover](DASHBOARD.md#wan-failover).
One WAN remains the default until an administrator enables the backup.

- [x] Discover a separate Ubuntu-managed Ethernet uplink and bind its selection to the interface name and MAC.
- [x] Run independent IPv4 checks from Ubuntu, switch after sustained loss and restore the recovered primary.
- [x] Reuse forwarding, NAT and device policy for the main LAN and routed VLANs. Keep management access unchanged.
- [x] Restore the selection on boot, journal temporary routes and test rollback and a missing primary gateway.
- [x] Include an isolated Linux route and firewall test in the installer.
- [ ] On Ubuntu verify both upstreams, DNS, the observed public IP and the security audit during failover.
- [ ] Test upstream loss with carrier, cable loss, failback, reboot without primary, VLAN changes and disabling from LAN.

### Phase 8E — Policy-based routing

Run `sudo bash install-firewalla-ubuntu.sh --policy-routing` on a confirmed
6Z or later router with device controls. This includes 8A–8D. The interactive
installer includes the same controls. Enable [WAN failover](DASHBOARD.md#wan-failover)
before adding [routing preferences](DASHBOARD.md#policy-based-routing).

- [x] Save, change and remove device, group and routed VLAN preferences.
- [x] Resolve device overrides first and let administrators order overlapping groups.
- [x] Preserve local routes, DNS redirection, device policy and inter-LAN filtering.
- [x] Reconcile group membership, active VLANs, backup health and DHCP gateway changes.
- [x] Test authenticated changes, scope validation, precedence, cleanup and routing audit failures.
- [ ] Verify distinct external IPv4 addresses on live clients with two WANs and a tagged switch.
- [ ] Check failover, recovery, reboot, withdrawals, a blocked client and inter-VLAN isolation on Ubuntu.
- [ ] Run `sudo bash install-firewalla-ubuntu.sh --security` after the next WAN check.

### Phase 8F — Static routes and DHCP reservations

Run `sudo bash install-firewalla-ubuntu.sh --addressing` on a confirmed router
with device controls through 6Z or later. Sign in and open [Addressing](DASHBOARD.md#addressing).
If prompted, reboot once to activate reservation files for existing dnsmasq
processes. New interactive installs include the files from startup.

- [x] Reserve IPv4 addresses for known or manually entered MACs on the main LAN and routed VLANs.
- [x] Validate addresses against subnet bounds, gateway, duplicates, leases and neighbor records.
- [x] Add or remove IPv4 routes through directly connected routers. Preserve default routes, SSH reachability and VLAN isolation.
- [x] Restore settings on startup and roll back rejected firewall, DHCP reload and persistence changes.
- [x] Include addressing in the dashboard, installer namespace test and security audit.
- [ ] Verify client lease renewal, removal and reboot persistence on the Ubuntu LAN and a tagged VLAN.
- [ ] Verify a live downstream router, device block enforcement, return routing and removal. Repeat the security audit.

### Phase 8G — Port forwarding and NAT management

Run `sudo bash install-firewalla-ubuntu.sh --nat` on a confirmed router with
device controls through 6Z or later. Sign back in and open [NAT](DASHBOARD.md#nat).
The interactive installer includes this page. Upgrading does not open any ports.

- [x] Manage IPv4 TCP and UDP forwards with optional source restrictions and same-LAN loopback.
- [x] Protect router ports, require reservations inside DHCP pools and guard network references.
- [x] Add destination-specific outbound NAT exceptions for the primary or backup WAN.
- [x] Restore rules at startup, check firewall hooks and exercise rule transactions in the installer namespace.
- [ ] Test allowed and denied clients, loopback, device blocks, disable during a connection and reboot on Ubuntu.
- [ ] Verify source preservation with an upstream return route and run `sudo bash install-firewalla-ubuntu.sh --security`.

### Phase 8H — IPv6 routing and firewall support

On a confirmed two-port Ubuntu router with device controls through 6Z or later,
run `sudo bash install-firewalla-ubuntu.sh --ipv6`. Sign in and open
[IPv6](DASHBOARD.md#ipv6). Clean interactive installs include the same
controls. IPv6 forwarding remains off until configured and rebooted.

- [x] Support primary WAN DHCPv6 prefix delegation, static routed prefixes and optional static WAN addressing.
- [x] Allocate a /64 per selected LAN, advertise SLAAC and optionally advertise local IPv6 DNS.
- [x] Apply stateful filtering, explicit service exceptions, device policies and directional inter-LAN grants.
- [x] Check chain placement, verify rules in an isolated installer namespace and monitor for renumbering.
- [ ] On Ubuntu, verify automatic delegation, WAN renewal, removal of obsolete prefixes, VLAN addressing and DNS.
- [ ] Test a separately routed static prefix, inbound denial and exception removal from another network, client blocks, ICMPv6 path MTU, cross-VLAN isolation and reboot.
- [ ] Run `sudo bash install-firewalla-ubuntu.sh --security` after startup and after disabling IPv6 and rebooting.

### Phase 8I — Local DNS records and custom DNS servers

Run `sudo bash install-firewalla-ubuntu.sh --local-dns` on a confirmed router
with device controls. Reboot once when prompted to attach the new DNS files.
Clean interactive installations include them from startup. Open
[Local DNS](DASHBOARD.md#local-dns) after signing back in.

- [x] Publish A, AAAA and reverse names across the main LAN and routed VLANs.
- [x] Configure up to three IPv4 or IPv6 upstreams or restore router defaults.
- [x] Preserve DoH priority, ad blocking and family listeners, validate edits and roll back failed reloads.
- [x] Exercise live local dnsmasq lookups, upstream forwarding and record removal, plus browser and API controls.
- [ ] Verify on Ubuntu with filtered, exempt and family clients and a tagged VLAN, including after reboot.
- [ ] Toggle DoH, verify selected upstreams and run `sudo bash install-firewalla-ubuntu.sh --security`.

### Phase 9A — WireGuard server

Use `sudo bash install-firewalla-ubuntu.sh --wg-server` on a confirmed router or use the interactive installer. Both install wireguard-tools and exercise the kernel, peer configuration and firewall cleanup in a temporary network namespace. The server starts disabled. It shares Firewalla’s WireGuard renderer and FireRouter’s MTU and masquerade helpers. Settings and the root-only private key live in /etc/firewalla/wg-server.json and /etc/firewalla/wg-server.key respectively. Back up the key separately. The policy service restores enabled tunnels at network startup. No cloud registration.

- [ ] On Ubuntu, run `--security`, connect from outside, verify DNS and main LAN access, check optional WAN egress, reboot, revoke the peer and verify access stops.

Open WireGuard on a trusted management network. Save a free private /24 and UDP port to generate the server identity. Enter the public endpoint hostname or IPv4 address for the device template. Generate a key pair on each device, add its public key and a unique tunnel IP, then use Settings to complete the profile locally. Verify public keys independently over a trusted channel. Enable the server and forward its UDP port on any upstream router. Refresh for handshake time and transfer counters.

Peers can reach the main LAN and gateway DNS. Internet access also permits destinations on the primary WAN, including the upstream network. IPv6 stays outside this tunnel. Removing the last peer stops the server.

### Phase 9B — WireGuard client

Upgrade a confirmed router with `sudo bash install-firewalla-ubuntu.sh --wg-client`. This includes both WireGuard roles, also available in interactive setup. The isolated installer test checks a loopback handshake, full and split route installation and teardown. The client reuses Firewalla’s profile parser, handshake window and renderer, FireRouter’s route and policy builders and the standby route journal. The policy service restores enabled roles on startup. Back up /etc/firewalla/wg-client.json and the root-only /etc/firewalla/wg-client.key separately.

Traffic originating on the main LAN uses a masked mark and routing table 30790. Priorities 30789–30790 preserve specific main routes before VPN selection and precede WAN policies. Forwarded connections pass the device policy chain before masquerading. Only replies may return from the tunnel. The client does not open a public listener.

- [ ] On Ubuntu, connect to a remote peer, verify handshake, LAN egress, split destinations, device blocks, port-forward replies, reboot persistence and `--security`. Disconnect and check that table 30790 and both rules are gone.

In WireGuard → WireGuard client, generate a key and register its public half on the remote server. Enter the assigned tunnel IPv4 address, server public key, endpoint and UDP port. Save, connect and refresh to check the handshake and counters. Disconnect before editing.

For an existing provider profile, put a root-owned mode 0600 file at /root/provider.conf, disconnect and run this on Ubuntu. Import replaces the client identity and leaves it disconnected.

```sh
sudo env NODE_PATH=/opt/firewalla/firerouter/node_modules /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/wireguard.js import-client /root/provider.conf
```

Use one IPv4 address and one peer. A preshared key is optional. DNS and MTU directives are ignored. Hooks and unsupported directives are rejected. Refresh and review before connecting.

Use up to 16 non-overlapping IPv4 CIDRs or 0.0.0.0/0. Routing starts immediately, even before a handshake. A down peer can interrupt connectivity. Router DNS, connected networks, static routes, VLANs and IPv6 keep their existing paths. Enable the Phase 9E kill switch to prevent forwarded traffic from falling back to WAN.

### Phase 9C — OpenVPN server and client

Upgrade a confirmed router with `sudo bash install-firewalla-ubuntu.sh --openvpn`. Interactive setup includes the same packages and service template. Both roles default to off. The installer checks TUN support, issues disposable certificates and tests a server/client handshake in a private network namespace.

The standalone service uses Firewalla’s vpn/Default.txt, vpn/server_config.txt and extension/vpnclient/OvpnConfig.js. FireRouter’s route, policy and NAT builders are shared with WireGuard. Enabled roles start after protected routing. No Encipher or Firewalla Cloud registration is used. The privileged service accepts a fixed local interface hook. Provider hooks, management options and external key paths are rejected. The server uses a local CA, TLS control channel encryption and a per-certificate allowlist. Removing a profile removes its unique certificate name from that list. Back up /etc/firewalla/openvpn.json and /etc/firewalla/openvpn/ together as secrets, separately from dashboard backups.

- [x] Verify generated client and server certificates, profile round trips, unsafe input rejection, API authentication and mobile controls. A macOS OpenVPN 2.7 loopback test verified TLS with null interfaces.
- [ ] On Ubuntu, verify the isolated installer handshake, connect externally, check gateway DNS, LAN and WAN scope, revoke a profile and verify reconnection fails.
- [ ] Verify provider egress, LAN device blocks, split routing, reboot, disconnect cleanup and `--security`.

#### Server setup

In **OpenVPN**, save a public hostname or IPv4 address, free UDP port and unused private /24 gateway ending in .1. Forward the UDP port to the firewall if it is behind another router. Peers get main LAN and gateway DNS access. The internet option also allows the primary WAN network. With the server disabled, issue a unique profile for each device on Ubuntu.

```sh
sudo env NODE_PATH=/opt/firewalla/firerouter/node_modules /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/openvpn.js issue Laptop
```

Transfer /root/Laptop.ovpn privately to that device. It contains a private key. Refresh the dashboard and enable the server. Revocation reconnects remaining peers and disables the server after the last peer. Use a new name for replacement profiles. Issued certificates last 825 days.

#### Client setup

Disconnect the client and place a root-owned mode 0600 provider file at /root/provider.ovpn. Import replaces the previous client profile and resets destinations to all IPv4.

```sh
sudo env NODE_PATH=/opt/firewalla/firerouter/node_modules /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/openvpn.js import /root/provider.ovpn
```

Use one IPv4 TUN remote with explicit port, UDP or TCP, inline CA, and inline certificate and unencrypted key or inline username and password. Use modern AEAD ciphers. Refresh, review the remote, save up to 16 non-overlapping IPv4 CIDRs and connect. The default 0.0.0.0/0 covers main LAN traffic except more specific main routes. Provider routes and DNS are ignored. Router traffic, VLANs and IPv6 keep their existing paths. Only one of the WireGuard and OpenVPN clients can run at once. With the Phase 9E kill switch off, WAN routing can resume when the tunnel stops.

Check startup with `sudo journalctl -u firewalla-openvpn@server -u firewalla-openvpn@client -n 40 --no-pager`.

### Phase 9D — Per-device VPN routing

Run `sudo bash install-firewalla-ubuntu.sh --vpn-routing` on a confirmed router. The interactive installer also stages these controls. The upgrade keeps existing routes and does not enable a tunnel. Both install paths test the nftables rules in an isolated network namespace.

The authenticated /v1/policy/vpn-routes endpoint uses the existing device policy lock, revision checks, Firewalla group records and device-first member selection. The rules follow Monitorable.vpnClient semantics. True selects the active client, null clears its routing bit and deleting a rule restores inheritance. The nftables table firewalla_vpn_routes only clears the shared VPN mark on original main LAN traffic after client marking and before WAN preferences. Both clients retain their existing FireRouter policy lookups, NAT and firewall checks. Group changes update the classifier and referenced groups cannot be deleted. Settings persist in /etc/firewalla/vpn-routes.json outside the dashboard backup. The security audit compares the live rules with the installed policy.

- [x] Test both defaults, inheritance, group precedence, stale and unknown targets, rollback, API authentication and mobile controls.
- [ ] On Ubuntu, compare external IPv4 addresses on two LAN clients with one selected. Repeat with each VPN client, check split routes, blocks, WAN preferences and group membership changes. Reboot and run `--security` before disconnecting and checking normal WAN access.

Open **VPN Routing** or choose **VPN routing** beside a device. The default **Active VPN** preserves previous behavior. To tunnel only selected devices, set **Normal WAN** as the default, then save **Active VPN** rules for those devices or groups. For a single exception, keep the VPN default and give the device a Normal WAN rule.

Up to 64 rules are shared by WireGuard and OpenVPN. Only one outbound client can be active. Explicit device rules override groups, then the first matching group wins. Use **Move up** to change group order. Removing a rule restores inheritance. Rules follow MAC addresses, so a randomized MAC may need a new rule.

Only main LAN IPv4 traffic matching the active profile’s destination prefixes uses the tunnel. Static and connected routes, router DNS, VLANs and IPv6 keep their paths. Normal WAN respects existing WAN preferences and failover. Reconnect applications after changes. With the Phase 9E kill switch off, traffic can use WAN if the VPN stops.

### Phase 9E — VPN kill switch

Upgrade a confirmed router with `sudo bash install-firewalla-ubuntu.sh --vpn-kill-switch`. The interactive installer also includes the switch. Both test strict and ordinary rules in an isolated network namespace. Installation leaves the switch off unless already enabled.

This adapts Firewalla’s strictVPN behavior from extension/vpnclient/VPNClient.js. The existing FireRouter policy routes, VPN mark and device and group selection remain in use. An nftables forward hook checks the actual outgoing interface before established traffic can pass. The rule permits marked IPv4 traffic to continue through normal checks on a VPN client interface and drops other forwarded traffic from protected devices. It works independently of tunnel state. Unlike the appliance’s fallback route in a VPN table, this guard also covers missing routes and disabled clients. No Encipher or cloud service is involved.

The switch is stored as strictVPN in /etc/firewalla/vpn-routes.json. Phase 9D files default to off. A checked nftables transaction replaces the owned IPv4 classifier with a dual-stack table. A saved strict policy must verify before forwarding starts. If startup fails, use local console access to inspect the network journal and nftables errors.

- [x] Test upgrade compatibility, device exceptions, group order, both client interfaces, IPv6 blocking rules, rollback, startup failure and dashboard controls.
- [ ] On Ubuntu, compare a protected device with a Normal WAN device using both VPN clients. Verify established and new sessions during disconnect, WAN failover, reboot and reconnect. Test IPv6 and split destinations. Run `--security` and verify disabling restores ordinary routing.

Open **VPN Routing → VPN kill switch**. To protect just one device, set **Normal WAN** as the default, save an **Active VPN** rule for the device, then turn on the switch. With **Active VPN** as the default, protection covers the whole main LAN except Normal WAN overrides.

Protection stays on after a reboot or manual disconnect. Without a tunnel, protected devices lose forwarded internet access. With a split tunnel, only destinations reached through the VPN are available. Forwarded IPv6, routed access to other LANs and replies through WAN port forwards are blocked for those devices.

Same-LAN traffic and local gateway services remain available. The router’s own DNS queries can still use WAN. VLAN clients and devices assigned to Normal WAN are outside the switch. As with other MAC-based policies, a randomized MAC can change which rule applies.

### Phase 9F — WireGuard site-to-site VPN

Upgrade each confirmed router with `sudo bash install-firewalla-ubuntu.sh --site-to-site`. Interactive installs include this feature. No listener or route is added until you connect. See [pairing instructions](DASHBOARD.md#site-to-site-vpn).

One remote private IPv4 LAN per router is supported. The peer’s AllowedIPs and the main routing table use that exact prefix. Source addresses are preserved. Each direction passes through FIREWALLA_POLICY for newly initiated connections. No VLAN access, internet exit, remote dashboard exception or DNS forwarding is added.

While enabled, a separate nftables forward rule drops traffic for the remote subnet if it would leave by any other interface. It is installed before forwarding at boot. Disconnecting removes this protection and the route. The client VPN kill switch still restricts selected devices. Site settings and the root-only key live in /etc/firewalla/wg-site.json and /etc/firewalla/wg-site.key outside dashboard backups.

After connecting, check `sudo wg show fwsite0`, `ip -4 route show dev fwsite0` and `sudo nft list table ip firewalla_site`. Test from hosts on both LANs. Check `sudo journalctl -u firewalla-network -b` if the tunnel fails to return after reboot.

### Phase 10B — Historical traffic charts

Run `sudo bash install-firewalla-ubuntu.sh --traffic-history` on a managed router. On 10A this updates the API, local archive and dashboard, restarting FireApi and ending active dashboard sessions. Earlier supported routers use the cumulative network upgrade. Interactive installation includes the charts.

FireApi records traffic every 15 seconds without requiring an open browser. The existing flows.sqlite stores minute totals for the current hour window and hourly totals for up to 30 days independently of raw flow retention. No additional daemon, package or cloud account is required. See [Traffic History](DASHBOARD.md#traffic-history).

### Phase 10C — Application usage reports

Run `sudo bash install-firewalla-ubuntu.sh --app-usage`. A managed 10A or 10B installation uses the API-only upgrade and signs out active sessions. Older supported routers use the cumulative network upgrade. Interactive installs include the report.

Configure Zeek on the monitored LAN for device attribution. The report works independently of blocking rules. FireApi stores minute totals for an hour and hourly totals for 30 days in flows.sqlite. First startup imports retained device records once. The report tables contain app IDs and device aggregates without hostnames. See [Application Usage](DASHBOARD.md#application-usage).

### Phase 10D — Security event timeline

Run `sudo bash install-firewalla-ubuntu.sh --security-timeline` on a managed router. Phase 10A and later use the FireApi-only upgrade, which ends current dashboard sessions. Earlier supported installations use the cumulative network upgrade. Interactive installs include the timeline.

The [timeline](DASHBOARD.md#security-timeline) reuses local alarms and FireRouter interface context. FireApi archives up to 10,000 security events for 30 days without requiring an open browser or adding a service. Active Protect and intrusion events depend on the configured monitors. The upgrade leaves enforcement settings unchanged.

### Phase 10E — Device detail pages

Run `sudo bash install-firewalla-ubuntu.sh --device-details` on a managed router. Sign in again and select a device name under **Devices**. Interactive installs include the pages. The upgrade restarts only FireApi on Phase 10A and later. Earlier supported versions use the cumulative network upgrade.

[Device details](DASHBOARD.md#device-details) uses existing local services and retention settings. No new daemon, database or remote lookup is required.

### Phase 10F — Network topology map

Run `sudo bash install-firewalla-ubuntu.sh --topology`, sign in again and open **Network Map**. On Phase 10A and later the installer restarts only FireApi. Earlier supported installations use the cumulative network upgrade. Interactive installs include the map.

The [map](DASHBOARD.md#network-map) reads the same authenticated snapshot as Devices and Network. It adds no discovery probes, dependencies, storage or cloud services.

### Phase 10G — Mobile-friendly interface

Run `sudo bash install-firewalla-ubuntu.sh --mobile` on a managed router and sign back in with your phone. The installer restarts only FireApi on Phase 10A and later. Earlier supported versions use the cumulative network upgrade. Interactive setup includes the responsive layout.

[Mobile navigation](DASHBOARD.md#mobile-navigation) uses the existing dashboard URL, administrator session, device data and FireRouter network information. No separate app or external service is required.

### Phase 10H — System diagnostics and logs

Run `sudo bash install-firewalla-ubuntu.sh --diagnostics` on a managed router. Sign in again and open [Diagnostics](DASHBOARD.md#diagnostics). Phase 10A and later restart only FireApi. Earlier supported installations use the cumulative network upgrade. Interactive installs include the page.

FireApi samples a fixed set of systemd units every 30 seconds. Service state and automatic restart count changes persist in alerts.sqlite for up to seven days or 1,000 records. The installer leaves watchdog activation and firewall policy unchanged. No journal group membership, extra listener or cloud access is required.

## Phase 11 release checklist

- [x] 11A. Bypass identity and policy enrichment for bandwidth, traffic and application reports. Test fresh and expired snapshots.
- [x] 11B. Implement hardware checks using the same wired port selection as interactive setup.
- [ ] Run `bash install-firewalla-ubuntu.sh --hardware` on each target. Record Ubuntu/kernel, drivers, speed, DHCP, DNS, NAT, Zeek, failover where configured, and post-reboot connectivity. A port inventory alone cannot qualify a target.
- [x] 11C. Implement read-only minute sampling and simulations of restarts and missed readings.
- [ ] Run `bash install-firewalla-ubuntu.sh --soak 1440 > soak.log` on an installed two-port router under representative load. Check for 1,441 samples, zero failures and exit zero. Retain the log outside the repository. Check throughput and client connectivity separately.
- [x] 11D. Add backup readback and a non-applying recovery check for a confirmed router.
- [ ] Restore on an isolated replacement, verify behavior after reboot, restore the recovery copy and record results.
- [x] 11E. Publish the [operator guide](OPERATIONS.md) and local Settings instructions.
- [x] 11F. Add [local upstream impact review](OPERATIONS.md#upstream-review) for both repositories. Record actual upstream baselines before importing changes.
- [x] 11G. Add `--release-check` for a clean candidate. A local pass is one part of qualification.
- [ ] Run clean installation, interrupted safeguard, upgrade and rollback tests. Verify exposure, quarantine, IPv6, DNS, mobile and owner recovery and the 7G boot checks. Resolve release blockers and document remaining limitations.
- [ ] Run the full test suite and release check on the exact candidate. Review the hardware, soak and disaster recovery evidence before declaring a stable version. No stable tag or release has been published.
