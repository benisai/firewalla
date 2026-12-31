# Phase 8H — IPv6 routing and firewall support

- Added the authenticated IPv6 page, local policy socket handler, installer
  option `--ipv6` and clean setup assets. The default remains off.
- Shared FireRouter's /64 allocator and Firewalla's rule builder, segment
  grants, device policy output, family settings and firewall transactions.
  No external control plane, Encipher or cloud account is required.
- Store settings in `/etc/firewalla/ipv6.json`. On confirmed startup, write
  temporary [networkd](https://man7.org/linux/man-pages/man5/systemd.network.5.html)
  profiles for DHCPv6-PD or static addressing, router advertisements and
  optional link-local DNS. Reuse [dnsmasq](https://thekelleys.org.uk/dnsmasq/docs/dnsmasq-man.html)
  dynamic binding for selected LANs.
- Start the IPv6 worker with routing. Reconcile active prefixes, primary
  WAN default route, device policy and segment changes every five seconds.
  Test the dedicated chains before applying them. Retain the original
  terminal drops when stopping. The worker also restores the forwarding
  switch to off on normal shutdown.
- Added restricted inbound service exceptions and outbound IPv6 blocks.
  IPv4-only filtering limitations and recovery steps are in the
  [dashboard guide](../standalone/DASHBOARD.md#ipv6).
- Added automated profile, policy, security audit, API and browser tests.
  The installer checks Linux IPv6 transactions in an isolated namespace.
  See the [live checklist](../standalone/README.md#phase-8h--ipv6-routing-and-firewall-support).
