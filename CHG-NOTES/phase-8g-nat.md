# Phase 8G — Port forwarding and NAT management

- Added the authenticated NAT page and local API for single-port TCP/UDP forwarding from the primary WAN to the main LAN or routed VLANs. Rules start disabled. Optional WAN source ranges and same-LAN loopback are independent.
- Added outbound masquerade exceptions by LAN, WAN and destination CIDR. Default masquerading stays in place for other traffic.
- Shared the original Firewalla port-forward rule builder, FireRouter masquerade helper, addressing checks, VLAN lock and DNS firewall transaction code. No Encipher, cloud, UPnP or DMZ service is needed.
- Added a DNAT guard ahead of generic forwarding, kept replies subject to outbound policy and limited WAN policy classification to original traffic. Router ports and referenced networks are protected.
- Save settings in `/etc/firewalla/nat.json`, track applied rules in `/run/firewalla-network/nat.json` and restore on network startup. Device policy backups do not include these network settings.
- Added `--nat`, clean installation assets, isolated kernel checks, security audit checks and API, browser and rollback tests. See the [Ubuntu checklist](../standalone/README.md#phase-8g--port-forwarding-and-nat-management) for live verification.

Inbound failover, IPv6 and port ranges are outside this release. A DHCP change on the WAN can require refreshing loopback rules. See the [dashboard guide](../standalone/DASHBOARD.md#nat).
