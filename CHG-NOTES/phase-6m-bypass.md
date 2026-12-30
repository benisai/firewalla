# Phase 6M — Family bypass protection

Upgrade a confirmed router with `sudo bash install-firewalla-ubuntu.sh --family`.
The installer updates the family services and dashboard, tests rules in an isolated network
namespace on Ubuntu and schedules an immediate refresh. DNS may briefly restart.

## Scope

Existing and new clients with adult filtering or SafeSearch automatically get these protections.
Both defaults remain off on a fresh installation. Explicit exemptions take precedence over
inherited settings. Ad Block exceptions do not disable Family rules.

- Firewalla dnsmasq checks the local Redis set `fw:bypass` before ad exceptions on all six family
  listeners. DNS Logs identifies these blocks separately from ads and adult filtering.
- Built-in domains cover common resolvers, browser discovery, Private Relay and selected VPN providers.
  The family timer checks the [HaGeZi encrypted DNS/VPN/Tor/proxy list](https://github.com/hagezi/dns-blocklists)
  via jsDelivr every four hours when needed. Invalid downloads leave the previous file intact.
  No Encipher or Firewalla cloud service is required.
- Firewalla's Iptables Rule builder and DNSCrypt provider stamps supply the IPv4 forwarding rules.
  In addition to DNS redirection and port 853 restrictions, selected resolver destinations are
  blocked on TCP/UDP 443 and 8443. The router's own upstream DoH stays outside this forwarding chain.
- Common tunnel defaults are blocked on TCP 1194/1723, UDP 500/1194/1701/2408/4500/51820
  and IP protocols GRE, ESP and AH. This may disrupt legitimate work VPNs or other services
  sharing these ports. Disable both family settings for a device to remove these restrictions.
  Existing network-wide DNS policies still apply.

This is best-effort filtering. There is no TLS inspection. Unknown endpoints, custom tunnels,
cached addresses, changes of MAC identity and traffic outside the router can evade these checks.

## Live Ubuntu checks

1. Sign back in. In Family, enable SafeSearch for one client and leave both features off for another.
2. From the protected client, query `dns.google` at the LAN gateway. Expect NXDOMAIN and a
   Bypass protection entry in DNS Logs. Compare the exempt client and check ordinary HTTPS on both.
3. Check `sudo iptables -nvL FW_FAMILY_BYPASS` during a known resolver or VPN connection attempt.
   Confirm the router's selected DoH upstream and existing family policies still work after reboot.
4. For refresh issues inspect `journalctl -u firewalla-family.service -u firewalla-dns-native.service`.

Local testing covered the packaged suite, simulated upgrade, live feed parsing and native fork DNS
responses. Linux forwarding and reboot checks remain pending on the router.
