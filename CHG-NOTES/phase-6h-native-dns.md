# Phase 6H — Firewalla DNS and native ad block counts

After a successful build, the installer clears the native unit's systemd
start counter once before activation. This allows recovery after a 6G
downgrade exhausted the retry limit. Normal crash limits remain in place.

Ubuntu compiler fix — the pinned fork calls pthread mutex functions without
their header. The build now includes `pthread.h`, initializes the static mutex,
and uses `-pthread` for compilation and linking. Undeclared functions remain
build errors. Rerun `--native-dns` after a failed compile.

Installer fix: Both unprivileged dashboard probes now run from `/opt/firewalla`.
If Node reported `ERR_INVALID_PACKAGE_CONFIG` under a private home, rerun
`--native-dns` with the updated installer. Home permissions stay unchanged.

Older installations now receive the complete flow module set and HostRecords
before the installer checks imports. The installer clears Zeek's systemd start
limit before restarting capture and again if rollback needs a restart. When
flow files change it also retries a failed, enabled Zeek service. Tested with
a staged Phase 6B upgrade and a forced restart failure using mocked systemd.

On a confirmed, hardened Ubuntu router run `sudo bash install-firewalla-ubuntu.sh --native-dns`.
This upgrades Ad Block and dashboard controls first. If DNS policy is staged for the next boot,
reboot and repeat the command. Sign back in and select Ad Block. Existing filter settings are preserved.
For fully local filtering choose Local and add your domains. Normal still uses the public list feed.

The installer downloads [Firewalla dnsmasq](https://github.com/firewalla/dnsmasq/tree/5a49ad83f12e8d3610b5e2a5fb742d6f69a7fad0)
and checks SHA-256 before building with Ubuntu libraries. The build script shows the generic Linux
options, compiler fixes and private hiredis socket changes. The fork is based on older dnsmasq code
and has a separate update lifecycle. It is opt-in. No Encipher or Firewalla cloud service runs.

- Ubuntu keeps DHCP and DNS on 53. Exempt clients keep port 1053. Only filtered LAN DNS is
  redirected to 1054 after a synthetic block produces NXDOMAIN and a native ACL record on UDP and TCP.
  The fork forwards remaining requests to the existing stock filter. No WAN listener is added.
- A private, memory-only Redis instance receives wildcard block and high-priority allow sets
  from the same compiled rules. The service checks for changes every two seconds.
- Only ad block records enter local statistics. Probes and allowed queries are excluded.
  Counts reflect requests, including retries. The worker samples the latest 8,192 records
  from the last minute every 15 seconds. Bursts and downtime may lose events. SQLite retains
  up to 100,000 events across both sources for seven days. Clear removes both histories.
- On service exit the stop hook restores stock redirection. To disable across boots use
  `sudo bash install-firewalla-ubuntu.sh --stock-dns`. Existing DNS connections may need to expire.

## Mini PC checks still needed

1. Check `systemctl status firewalla-dns-native` and `sudo journalctl -u firewalla-dns-native -n 30`.
2. Block a test domain in Ad Block. From a filtered LAN client query the gateway over UDP and TCP.
   Verify Native blocks increments, then check an exempt device and an allow exception.
3. Stop the native service, check new LAN lookups and DHCP, then start it and verify after reboot.
   The isolated macOS tests and simulated installer upgrade do not exercise Ubuntu systemd or live NAT.
