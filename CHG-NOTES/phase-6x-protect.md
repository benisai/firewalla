# Phase 6X — Active Protect and local threat intelligence

Fresh installs include Active Protect. Upgrade a configured router with
`sudo bash install-firewalla-ubuntu.sh --protect`. Sign back in after the API restarts.

## Local coverage

- Monitoring defaults to an empty, administrator-maintained list. No Bone, Encipher, cloud reputation service or bundled live feed is used.
- Firewalla's original policy factory fields, Active Protect predicate and IntelAlarm destination formatter now live in `alarm/ActiveProtectCore.js`. The standalone worker shares category matching, Zeek observations, the local AlarmCore store, public-address filtering, DNS lookup and iptables rule builder.
- Fresh LAN Zeek rows must match the client's current MAC and IPv4. During the first minute after a connection starts, a listed destination IP or observed domain (including subdomains) can generate an alert. Coverage depends on Zeek timing and visible names. Failed DNS lookups also supply names.
- A new local heuristic reports 30 distinct failed DNS names per device in one minute. Filters and normal software can trigger it. This signal never blocks. The SQLite checkpoint suppresses repeats for 15 minutes with up to 1,000 keys and 20 new threat alerts per poll.
- Block mode drops forwarded LAN traffic to listed public IPv4 addresses and exact domain A records. Router DNS on port 1053 refreshes names each minute. The configured upstream sees those queries. Failed refreshes retain previous mappings where available. The page flags stale or unresolved names. After reboot, saved mappings from the last edit may be stale until refresh.
- Manual firewall exceptions precede threat blocks. Dashboard custom rules follow them. Shared addresses can overblock, and rotating addresses, subdomains or missing DNS results can escape blocking. This does not inspect encrypted payloads or implement IPv6 reputation. An alert records an observation, never a verified drop.
- Configuration lives in `/etc/firewalla/protect.json`. Encrypted backups include mode and targets only. Older backups default to an empty monitor list.

## Verification

The packaged test suite covers dashboard edits, indicator validation, stale writes, rule rollback, DNS outage, reboot initialization, monitor transitions and alert suppression.

Pending on Ubuntu, use a harmless public test destination you control. Add its address in monitor mode, connect from the Pixel and check Alerts. Switch to block, retry and check `sudo iptables -nvL FIREWALLA_POLICY`. Verify persistence across reboot, then turn protection off and check connectivity again.
