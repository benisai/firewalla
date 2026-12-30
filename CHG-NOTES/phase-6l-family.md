# Phase 6L — Family protection and SafeSearch

Run `sudo bash install-firewalla-ubuntu.sh --family` on the confirmed router. This updates the dashboard
and DNS policy, reuses an enabled and running native resolver or builds the pinned Firewalla fork.
DNS can pause during the upgrade. Sign back in and open Family. Both features are opt-in.
No Encipher or Firewalla cloud account is needed.

## Implementation

- Shared helpers from FamilyProtectPlugin and SafeSearchPlugin apply device state and generate tagged CNAMEs.
  The installer extracts Firewalla's search mappings for Google, Bing, DuckDuckGo, Brave and strict YouTube.
- Adult filtering downloads [HaGeZi NSFW](https://github.com/hagezi/dns-blocklists#nsfw) via jsDelivr.
  The existing domain validator checks the feed before atomic replacement. The local Redis set
  `fw:family` takes precedence over ad exceptions. Family blocks appear in DNS Logs separately from ad hits.
- The hourly timer checks enabled features. Adult data refreshes daily and SafeSearch IPv4 targets
  every four hours. Failed downloads leave the previous file in place. The router uses its configured
  upstream for target lookups, including DoH when enabled.
- Defaults and MAC overrides persist in `/etc/firewalla/adblock/devices.json`. Native listeners on
  1055–1060 handle adult, SafeSearch or both, with and without ad filtering. Protected clients have
  routed IPv4 TCP and UDP port 53 redirected and port 853 blocked. Quarantine still applies.

## Verification and recovery

The packaged suite, simulated upgrade and local fork queries passed. On Ubuntu, check
`systemctl is-active firewalla-dns-native firewalla-family.timer`. Enable both overrides on one client.
From that client run `dig @10.10.0.1 www.google.com +short` using your LAN gateway.
Expect `forcesafesearch.google.com.` and compare with an exempt device. Check an adult list entry
for NXDOMAIN and a Family log entry. Repeat after reboot. Check refresh via
`sudo systemctl start firewalla-family.service` and `journalctl -u firewalla-family.service`.

DNS filtering cannot inspect individual pages. Cached answers, VPNs, client DoH and MAC changes can
bypass device rules. A stopped native resolver interrupts protected DNS. Restore the service or turn
off both defaults and clear explicit On overrides before switching to stock DNS. For CLI recovery use
`sudo /opt/firewalla/standalone/adblock.sh family default off` and repeat with `safeSearch`.
Replace `default` with the device MAC to disable an individual override.
