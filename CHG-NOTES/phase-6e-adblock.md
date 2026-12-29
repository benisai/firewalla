# Phase 6E — DNS ad blocking

## Install and verify

Existing managed installations can run one of these commands with the new bundle.

- `sudo bash install-firewalla-ubuntu.sh --adblock` enables HaGeZi Multi Normal plus local rules.
- `sudo bash install-firewalla-ubuntu.sh --adblock local` uses only local rules and makes no feed request.

Reboot once when the installer reports pending attachment. The service drop-in adds
`--servers-file` to the existing LAN dnsmasq process. No routing restart is performed
during installation. Fresh installs already include the attachment and start with
filtering off. Run the following on Ubuntu to check the state.

```bash
ad=/opt/firewalla/standalone/adblock.sh
sudo "$ad" status
systemctl list-timers firewalla-adblock.timer
```

For a controlled test, add `example.com` to the block file, enable a mode, then
run both queries against your LAN gateway. Both should return NXDOMAIN.
Remove the test entry, apply again and verify normal resolution.

```bash
sudoedit /etc/firewalla/adblock/block.txt
sudo "$ad" apply
dig @10.10.0.1 example.com A
dig @10.10.0.1 example.com AAAA
```

## Manage the filter

Run `sudo /opt/firewalla/standalone/adblock.sh` followed by one command.

| Command | Effect |
| --- | --- |
| enable | Fetch Normal and combine it with custom rules |
| local | Enable custom rules only |
| apply | Rebuild the selected mode using local files and the cached feed |
| update | Refresh Normal if selected |
| disable | Remove filtering while preserving the local files |
| status | Show saved mode, block rule count and resolver attachment |

Edit `block.txt` and `allow.txt` in `/etc/firewalla/adblock/`. Use one plain
domain per line. Lines starting with # are comments. Rules cover subdomains.
An allow entry overrides blocking throughout its subtree. Run `apply` after edits.
A disabled filter stays off until enabled. For update failures check
`sudo journalctl -u firewalla-adblock.service -n 30`.

## Design and limits

AdblockPlugin and the Ubuntu worker share policy selection, enabled-list logic and
atomic file publication. The worker shares Firewalla's DNS label checks. Stock
dnsmasq server rules replace appliance-specific hash directives. The daily systemd
timer follows the original refresh interval. Normal mode downloads the
[HaGeZi domain feed](https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/multi-onlydomains.txt)
over HTTPS. No client queries or device records are sent to the list provider.
The feed is downloaded separately and is not bundled.

Size, syntax, declared entry count and dnsmasq checks precede publication.
The running resolver receives SIGHUP and a DNS health check. On failure the worker
restores the previous file and retries the reload. The first attachment takes
effect at router startup and needs a separate live check. Client DNS caches
can delay changes. Only requests through the LAN resolver are covered.
External or encrypted DNS can bypass filtering. IPv6 forwarding is unchanged.

Local verification used dnsmasq 2.93 on isolated loopback ports, 196,799 Normal
entries, A and AAAA, subdomains, exceptions and live disable. The upgrade simulation
used the 6D bundle with mocked systemd. Live Ubuntu verification remains open.
