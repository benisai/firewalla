# Feature review after Phase 10P

Compared the Firewalla and FireRouter source in commit `3befea51e` with the
[standalone modules](../standalone/), [local API](../api/local-server.js),
[dashboard](../standalone/DASHBOARD.md) and [installer](../standalone/install-ubuntu.sh).
This is a source review of the local checkout. It does not establish parity with a
particular appliance firmware or mobile app release.

**Historical planning note.** For the current audit and proposed Phases 16–19, see the [post-15 review](upstream-audit-15.md) and [roadmap](../README.md#roadmap).

The original recommendation was to start with **12A**. The dashboard can already show rule totals and sampled matches.
A blocked traffic history would let an operator explain a specific connection and
verify the directional and IPv6 changes that follow. Keep 7G and the Phase 11
hardware, stability, recovery and release checks open.

## Phase 12 — Firewall coverage

| Item | Current behavior and proposed change | Original code to review |
| --- | --- | --- |
| 12A | [Rule statistics](../standalone/rule-stats.js) count packets. Add a bounded, searchable drop history with timestamp, interface, endpoints, protocol and rule ID when known. Distinguish sampled events from total packets and report collection gaps. | [ACL audit](../sensor/ACLAuditLogPlugin.js), [ACL alarms](../sensor/ACLAlarmLogPlugin.js) |
| 12B | [Geo rules](../standalone/custom-rules.js) match outbound IPv4 destinations. Preserve existing rules and add source matching for inbound traffic. Distinguish router input from forwarded traffic and test established replies and administrator access. | [Policy direction](../alarm/Policy.js), [iptables control](../control/IptablesControl.js) |
| 12C | [Implemented IPv6 updates, versioned sets, firewall-wide inbound matching and outbound device, group and firewall diagnostics](phase-12c-ipv6-geo.md). Ubuntu verification remains open. | [CountryUpdater](../control/CountryUpdater.js), [ipset control](../control/IpsetControl.js) |
| 12D | [Implemented IPv6 prefix and AAAA matching](phase-12d-ipv6-destinations.md) for devices and groups. Live Ubuntu checks remain open. | [DomainBlock](../control/DomainBlock.js), [DomainIPTool](../control/DomainIPTool.js) |
| 12E | [Implemented firewall, LAN and VLAN scopes, weekly hours, expiration and diagnostics](phase-12e-rule-scopes.md). Live verification remains open. | [Policy](../alarm/Policy.js), [policy manager](../alarm/PolicyManager2.js) |
| 12F | [Implemented NAT → Inbound exposure](phase-12f-inbound-exposure.md) with separate saved forwards, observed connections and passive local UPnP leases. Live verification remains open. | [Inbound flow sensor](../sensor/OpenPortByInboundFlowSensor.js), [UPnP leases](../sensor/UPNPSensor.js) |

## Phase 13 — Device insights and family controls

[Implemented 13A–13G](phase-13-device-insights.md). Live router and Suricata trials remain open.

| Item | Proposed integration | Original code to review |
| --- | --- | --- |
| 13A ✓ | Enrich [identity](../standalone/identity.js) with locally advertised names and services. Preserve manual aliases. Offer Wake-on-LAN on the selected device’s LAN. | [Bonjour](../sensor/BonjourSensor.js), [SSDP](../sensor/SSDPSensor.js), [Wake-on-LAN](../sensor/WOLSensor.js) |
| 13B ✓ | Add opt-in presence alerts to [Notifications](../standalone/alerts.js). Suppress false alarms during router startup or missing telemetry. | [Device offline](../sensor/DeviceOfflineSensor.js), [alarm types](../alarm/Alarm.js) |
| 13C ✓ | Compare upload volume with a device’s own history and surface the destinations behind a spike. Keep data quotas independent. | [FlowMonitor](../monitor/FlowMonitor.js), [data usage](../sensor/DataUsageSensor.js) |
| 13D ✓ | Extend acknowledgment with scoped, expiring alert exceptions. Muting a notification must leave enforcement intact. | [ExceptionManager](../alarm/ExceptionManager.js) |
| 13E ✓ | Combine [observed app minutes](phase-10c-app-usage.md) with [quota enforcement](../standalone/quotas.js). Avoid double counting simultaneous flows and explain that background activity can count. | [AppTimeUsageManager](../alarm/AppTimeUsageManager.js), [app classification](../sensor/AppTimeUsageSensor.js) |
| 13F ✓ | Add local pending requests and time-limited grants scoped to a device and app. Keep unrelated blocks in effect. | [AccessRequestManager](../alarm/AccessRequestManager.js), [request API](../sensor/AccessRequestSensor.js) |
| 13G ✓ | Complement [outbound TCP scan detection](../standalone/intrusion.js) with optional signature alerts. Test resource usage alongside Zeek before enabling capture. Replace the upstream cloud ruleset dependency with local imports. | [Suricata capture](../sensor/PcapSuricataPlugin.js), [event translation](../net2/SuricataDetect.js), [ruleset dependencies](../sensor/SuricataRuleSetSensor.js) |

## Phase 14 — DNS and LAN services

| Item | Proposed integration | Original code to review |
| --- | --- | --- |
| [14A ✓](phase-14a.md) | Offer recursion as a DNS upstream alongside existing custom resolvers and DoH. Verify local records, ad blocking, family policies and DNSSEC failures. | [Unbound plugin](../sensor/UnboundPlugin.js), [resolver templates](../extension/unbound/) |
| [14B ✓](phase-14b.md) | Provide LAN time with chrony and optional redirection. Show upstream clock health before enforcing it. | [NTPRedirectPlugin](../sensor/NTPRedirectPlugin.js), [chrony](../extension/chrony/) |
| [14C ✓](phase-14c.md) | Reflect discovery only between selected networks. Discovery must not grant access to the advertised services. | [FireRouter mDNS reflector](../firerouter/plugins/mdns_reflector/) |
| [14D ✓](phase-14d.md) | Configure multicast sources and downstream interfaces explicitly. Check VLAN isolation. | [IGMP proxy](../firerouter/plugins/igmp_proxy/), [multicast routes](../firerouter/plugins/mroute/) |
| [14E ✓](phase-14e.md) | Pilot a guest VLAN with timed access on Ubuntu. Identify which upstream functions require the Firewalla AP controller before porting them. | [Captive portal](../sensor/CaptivePortalPlugin.js), [portal services](../extension/captiveportal/) |
| [14F ✓](phase-14f.md) | Connect compatible switches or access points to local authentication and map authorized clients to existing groups. | [FreeRadiusSensor](../sensor/FreeRadiusSensor.js), [FreeRADIUS](../extension/freeradius/) |

## Phase 15 — WAN and VPN

| Item | Proposed integration | Original code to review |
| --- | --- | --- |
| [15A ✓](phase-15a.md) | Compare WAN and upstream address observations, report uncertainty when unavailable and notify on changes. Make external probes explicit. | [PublicIPSensor](../sensor/PublicIPSensor.js), [DoubleNatPlugin](../sensor/DoubleNatPlugin.js) |
| [15B ✓](phase-15b.md) | Add PPPoE to WAN selection. Protect credentials and test reconnect and installer rollback. | [PPPoE interface](../firerouter/plugins/interface/pppoe_intf_plugin.js) |
| [15C ✓](phase-15c.md) | Extend [standby WAN](../standalone/standby.js) with weighted paths. Test connection affinity, DNS, policy routes and failure of either link. | [FireRouter routing](../firerouter/plugins/routing/routing_plugin.js) |
| [15D ✓](phase-15d.md) | Offer bridges and bonds where spare ports exist. Check VLAN membership, management reachability and recovery. | [Bridge](../firerouter/plugins/interface/bridge_intf_plugin.js), [bond](../firerouter/plugins/interface/bond_intf_plugin.js) |
| [15E ✓](phase-15e.md) | [VPN selection](../standalone/vpn-routing.js) currently targets main LAN IPv4. Add VLAN selection, tunnel DNS and dual-stack routing. Test disconnects with each kill switch setting. | [VPNClientEnforcer](../extension/vpnclient/VPNClientEnforcer.js) |
| [15F ✓](phase-15f.md) | Move beyond one active outbound client. Isolate profile routes, DNS and health checks. Permit fallback only to configured paths. | [VPNClient](../extension/vpnclient/VPNClient.js), [VPNCheckPlugin](../sensor/VPNCheckPlugin.js) |

## Scope

Reuse individual helpers and data models where possible. Several original modules
depend on appliance services, cloud assets or paired apps. Keep Encipher, remote
management, cloud intelligence and appliance-specific hardware controls out of the
Ubuntu runtime. This review changes documentation only.
