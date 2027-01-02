# Phase 12B — Bidirectional IPv4 Geo-Blocking

Fresh interactive installs include this feature. On an existing managed
router run the current installer with `--geo-blocking`. Sign back in and
open [Geo-Blocking](../standalone/DASHBOARD.md#geo-blocking).

- Existing lists and counter identities remain outbound. Edit a rule to change
  direction, or manage independent outbound, inbound and combined lists.
  Changing direction resets that rule’s statistics.
- Reuses Firewalla’s direction names, policy ordering, iptables rule builder,
  country and region ipsets, rule statistics and ACL samples. FireRouter supplies
  WAN interfaces and the existing transaction helper manages only the dedicated
  `FW_GEO_IN` chain and hooks in the IPv4 mangle table.
- New connections on the primary and configured standby WAN match source
  ranges in INPUT and FORWARD after destination translation. Established
  sessions, replies and LAN hairpin connections stay outside the inbound check.
  Local DHCP replies and SSH and HTTP from the approved administrator address
  continue to the existing firewall. No new access is granted.
- Device and group rules use the reserved IPv4 address and destination
  interface, never the upstream gateway’s MAC. Unreserved members have no
  inbound coverage. The UI flags these members. Global protection requires
  no reservations. Rule counters aggregate both directions for combined rules.
- The installer exercises hook installation, replacement and removal in an
  isolated network namespace. The security audit checks active inbound hooks
  and rules. GeoIP lookups remain local. IPv6 country matching is Phase 12C.

## Live verification pending

Keep a LAN or console session. Check the approved SSH connection, a permitted
WAN source and a blocked WAN source against a test port forward. Confirm a
LAN-initiated connection receives replies. Compare **Rules** packet totals with
**Blocked Traffic** samples, then test pause, reboot, failover and removal.

```sh
sudo bash install-firewalla-ubuntu.sh --security
sudo iptables -t mangle -nvL FW_GEO_IN
```

The chain exists only while at least one inbound rule has a target.
