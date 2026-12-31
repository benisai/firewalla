# Phase 8D — Multi-WAN and automatic failover

Run `sudo bash install-firewalla-ubuntu.sh --multi-wan`. This includes
8A–8C and restarts FireRouter, FireMain and FireApi. Sign back in and open
[Network → WAN failover](../standalone/DASHBOARD.md#wan-failover).
The installer keeps routing running and leaves failover off by default.

## Implementation

- Reuse FireRouter's WAN configuration reader, probe threshold, forwarding
  and masquerade builders. Extract the routing plugin's takeover decision
  into a shared helper. Firewalla's ping parser reads interface-bound
  Ubuntu probes. No Encipher or Firewalla cloud calls are needed.
- The dashboard uses the authenticated device socket. A confirmed router
  saves an explicit backup name and MAC in `/etc/firewalla/standby.json`.
  The network service starts the standby worker on subsequent boots.
  A confirmed router can boot without the primary gateway if the saved
  backup has its own gateway and a distinct subnet.
- A systemd worker checks both links, reports status and logs switches.
  Temporary IPv4 policy rules preserve specific routes and primary-source
  replies. Table 30811 and rule priorities 30810 and 30811 must be free.
  A runtime journal tracks additions for cleanup without flushing networkd
  routes. The main LAN and active VLANs get separate backup forwarding and
  NAT. Changes share the VLAN lock. The security audit checks standby
  health freshness and expected firewall rows.
- Installation tests two dummy links in a private Linux network namespace.
  Local tests cover selection, outage and recovery thresholds, authenticated
  changes, browser controls, rollback, cold boot and policy order.

## Scope and verification

One primary and one Ubuntu-configured wired IPv4 backup. No load balancing,
session migration, second WAN management listener or automatic Netplan edits.
DNS remains under the existing resolver configuration. The standby selection
is separate from the configuration export. Validate both live internet
connections, DNS and reboot behavior on hardware before relying on failover.
