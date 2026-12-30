# Phase 6K — DNS over HTTPS

## Installation

Run `sudo bash install-firewalla-ubuntu.sh --doh` on a managed router.
This includes the dashboard update and preserves the installed native resolver.
Reboot once after successful installation. The new network startup step moves
the original upstream addresses into reloadable server files before DHCP
starts. Subsequent provider switches use SIGHUP and require no reboot.
Interactive setup attempts the same installation before its routing trial.
If the proxy download fails, complete setup and retry with `--doh`.

## Implementation

- Shared Firewalla's provider validation and TOML generation in
  `extension/dnscrypt/config.js`. Reused its static server stamps, template
  and Linux binaries pinned to commit `010558d62108be7a023d370cb873bb6567069316`.
  The installer checks SHA-256 and runs each configuration through the
  binary's own validator as an unprivileged user.
- Only the selected provider runs, under a dynamic systemd account.
  Loopback ports 8854, 8855 and 8856 correspond to Cloudflare, Google and Quad9.
  Static IPv4 endpoints avoid bootstrap lookups. No Encipher, Bone, appliance
  account or remotely managed provider catalog is required.
- The main and exempt listeners use the same upstream choice. The native
  filter continues to forward to the main listener. A failed candidate test
  leaves the previous provider selected. A later outage does not automatically
  send queries to plaintext DNS. See [scope and controls](../standalone/DASHBOARD.md#dns-over-https).

## Verification and recovery

130 packaged tests and 22 original DNSCrypt tests passed. Each provider
answered a direct HTTPS request for example.com. Isolated stock dnsmasq
tests checked allow exceptions, reload and an unavailable upstream. The
upgrade simulation used mocked systemd. The Linux binary still needs a live
Ubuntu check.

After choosing Cloudflare, check `systemctl is-active firewalla-doh@cloudflare`
and `dig @127.0.0.1 -p 8854 example.com`. Query the LAN gateway from a
filtered and an exempt device. Verify ad blocking and repeat after reboot.
To restore original DNS from the console, run
`sudo /opt/firewalla/standalone/adblock.sh doh off`.
