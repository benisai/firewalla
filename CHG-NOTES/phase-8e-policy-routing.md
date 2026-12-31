# Phase 8E — Policy-based routing

Upgrade with `sudo bash install-firewalla-ubuntu.sh --policy-routing`.
The installer includes 8A through 8D and restarts FireRouter, FireMain,
FireApi and the standby worker if active. An active backup can briefly lose
traffic. Use LAN or console access when upgrading during failover.

## Changes

- [Network → Policy-based routing](../standalone/DASHBOARD.md#policy-based-routing)
  supports device MACs, Firewalla groups and routed VLANs. No route preference
  is installed by default. A working second WAN is required to steer traffic.
- The authenticated API checks LAN membership and forwards revisioned edits
  through the existing policy socket. Preferences persist in
  `/etc/firewalla/wan-policies.json`, outside the configuration export.
- Smart Queue and WAN preferences share device and ordered group expansion.
  Device overrides are evaluated first, then groups and finally VLANs.
  The worker rereads memberships and live VLAN interfaces on each WAN check.
- FireRouter's existing policy argument builder and regular WAN mask are
  shared with the standalone worker. The nftables table `ip firewalla_pbr`
  marks only matching IPv4 traffic entering a managed LAN. It preserves
  existing routing and QoS marks. Preference rules grant no firewall access.
- Mark `0x1fe/0x1ff` uses priority 30801 for specific main routes and
  priority 30802 for the secondary default in table 30802. The standby
  journal logic tracks exact additions. Backup loss removes classification
  and the extra lookup. Primary preferences follow ordinary 8D failover.
- The installer checks marked, unmarked and local route lookups in its
  temporary Linux namespace. The security audit checks applied revisions,
  masked lookups, gateway and nftables chains. No cloud or Encipher services
  are used.

## Verification

Automated tests cover the dashboard, API, precedence, changed memberships,
health fallback, foreign table conflicts and cleanup. Live WAN selection,
firewall enforcement and reboot recovery still require Ubuntu hardware.
