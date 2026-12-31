# Phase 8F — Static routes and DHCP reservations

Upgrade with `sudo bash install-firewalla-ubuntu.sh --addressing` and open
[Addressing](../standalone/DASHBOARD.md#addressing). The installer includes
8A–8E and restarts FireRouter, FireMain, FireApi and the standby worker if
active. Backup traffic may briefly disconnect. The main router stays up.

Existing dnsmasq processes need one reboot to load the new hosts-file
directive. Reservations can be saved beforehand. Subsequent edits signal only
the affected service. Static routes are available immediately.

## Implementation

- Share Firewalla's per-interface dnsmasq host line and lease conflict check
  with the original DNS module. Each managed LAN has a separate runtime
  hosts file. The dashboard accepts up to 512 IPv4 reservations and checks
  active leases and neighbors without deleting leases.
- Share FireRouter's route argument builder and IPv4 subnet validation.
  Install up to 64 canonical IPv4 networks or host routes (/8 through /32)
  in the main table with metric 50 and protocol 197. Reject overlapping routes,
  off-link next hops and destinations covering the configured SSH client.
- Downstream LAN routes use the existing device chain and connection
  tracking on that interface only. The security audit checks route identity,
  forwarding rules and attached reservation files.
- The authenticated policy socket serializes revisions. Changes share the
  VLAN lifecycle lock. Saved settings live in `/etc/firewalla/addressing.json`
  outside the configuration export. Runtime journals track owned routes
  for cleanup. No Firewalla cloud or Encipher dependency was added.
- The installer tests route creation, lookup, removal, forwarding and
  dnsmasq syntax in an isolated Linux network namespace.

## Verification

Local tests cover browser actions, authorization, overlap and lease conflicts,
policy order, route rollback, DHCP reload failures and dnsmasq syntax.
Confirm actual lease delivery, downstream forwarding and reboot recovery
on the Ubuntu router before relying on these changes.
