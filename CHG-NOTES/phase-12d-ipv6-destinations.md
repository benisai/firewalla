# Phase 12D — IPv6 destination rules

Clean installs include the changes. On a managed Ubuntu router, run
`sudo bash install-firewalla-ubuntu.sh --rules`. Sign in and allow a minute
for DNS refresh. The update keeps the existing IPv6 routing configuration.

## What changed

- **Rules → New rule** accepts IPv6 hosts and aligned prefixes for devices
  and groups. TCP, UDP, port ranges and exceptions retain their priority.
- Exact domains, app seeds, category entries and eligible Zeek-learned
  names use parallel A and AAAA queries through the existing local resolver.
  The dashboard shows address coverage and **Check a connection** evaluates
  IPv6 against the applied snapshot.
- Firewalla's bounded DomainBlock lookup, PolicyCore, app catalog, MAC
  scopes, rule builder and counters feed FireRouter's existing FW6_POLICY
  chain. The IPv4 compiler never emits IPv6 destinations. The installer
  checks a group prefix and an AAAA host inside its Linux network namespace.
  No Encipher or Firewalla cloud service is required.

## DNS failures and limits

A saved block survives a lookup failure. Stale allow addresses stop matching.
If a blocked name has no saved AAAA data and the query fails, affected devices
temporarily lose routed IPv6 until a successful refresh. A confirmed negative
answer alone does not trigger that guard. Each family accepts up to 16 answers
per name. App matches exclude local and special-use ranges. Alternative DNS
answers can miss a rule and shared CDN addresses can affect unrelated traffic.

## Ubuntu checks still pending

- Verify a group block and a device exception against an IPv6 host and prefix.
- Compare counters and diagnostics with real traffic to a dual-stack domain,
  an AAAA-only name, a selected app and an unrelated site.
- Verify DNS rotation, transient failure, recovery, pause, removal and reboot.
