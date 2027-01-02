# Phase 12C — IPv6 Geo-Blocking

Clean installations include the database and rules. On an existing managed
router run `sudo bash install-firewalla-ubuntu.sh --geo-blocking`. Allow a
minute for policy reconciliation. Sign back in and check **Geo-Blocking**
for the IPv4 and IPv6 release dates. The installer leaves IPv6 routing
settings unchanged.

## Coverage

- Outbound country and region blocks follow existing device, group and
  firewall priorities on routed IPv6 networks. A country block alone no
  longer disables all IPv6 forwarding for that device. Domain, application
  and family protection restrictions still apply.
- Firewall-wide inbound lists match new connections from the primary WAN
  before IPv6 service exceptions. Established replies continue through
  FireRouter. DHCPv6 and ICMPv6 to the router retain the existing host checks.
  Inbound device and group rules remain scoped to IPv4 reservations.
- **Rules → Check a connection** accepts an IPv6 destination for a device or
  an IPv6 source for firewall-wide inbound Geo-Blocking. Results show the
  applied database and country. The check sends no packets.

## Implementation and verification

Firewalla's country catalog, geoip-lite record layout, policy ordering,
iptables builder and rule counters feed FireRouter's existing IPv6 chains.
The [DB-IP Country Lite](../standalone/GEOIP-LICENSE.md) updater verifies
one CSV for both families. Local lookups and versioned inet6 sets use
128-bit inclusive bounds clipped to 2000::/3. A failed verification retains
the previous data. No Encipher or Firewalla cloud connection is required.

Automated checks cover conversion, integrity fallback, prefix boundaries,
rule direction, exceptions, rollback and diagnostics. The installer tests
IPv6 set matching in a temporary Ubuntu network namespace.

- [ ] Verify a real delegated prefix, DHCPv6 renewal and a VLAN client.
- [ ] Compare a blocked and an allowed destination with diagnostics and counters.
- [ ] Check a new WAN source against an existing service exception, verify
      return traffic and repeat after pausing, rebooting and removing the rule.
