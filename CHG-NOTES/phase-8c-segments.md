# Phase 8C — Network segmentation and inter-VLAN access

Upgrade a confirmed router with device controls using
`sudo bash install-firewalla-ubuntu.sh --segments`. This includes 8A and 8B.
The installer restarts FireRouter, FireMain and FireApi. The main network,
firewall and capture services stay up. Sign in again and open
[VLANs → Inter-LAN access](../standalone/DASHBOARD.md#inter-lan-access).

## What changed

- The dashboard grants and revokes one directional IPv4 rule at a time.
  TCP and UDP require one destination port. Ping allows echo requests and
  replies. All IPv4 covers all protocols between the two networks.
- Existing VLAN profiles have no exceptions. The revisioned list lives in
  `/etc/firewalla/vlans.json` alongside the VLAN definitions, outside the
  configuration export. No Encipher or cloud service is involved.
- FireRouter provides validated network plans, the forwarding chain and
  its terminal drop. Firewalla's `net2/Iptables.Rule` renders scoped matches
  using the original/reply direction pattern from `control/Block.js`.
  Traffic in the initiating direction passes through `FIREWALLA_POLICY`.
  Replies require established connection tracking. There is no inter-LAN NAT.
- The policy socket and VLAN services serialize rule changes. A tested
  iptables-restore transaction changes only affected rows. A failed save
  triggers the inverse transaction. The second network to start restores
  access and the first to stop removes it.
- The installer exercises rule insertion, lookup and removal in a temporary
  Linux network namespace. The security audit checks rule counts, matches
  and device policy order. The startup test now uses staged installer assets.

## Hardware verification

With two tagged clients, check default isolation, allow a single known
service, verify other ports and reverse initiation stay blocked, then revoke.
Repeat after a reboot and check WAN access, DNS, DHCP and the security audit.
Same-LAN switching and gateway services remain outside these forwarding rules.
