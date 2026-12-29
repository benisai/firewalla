# Phase 6D — Local Zeek flows

Run `sudo bash install-firewalla-ubuntu.sh --flows` with the new bundle.
The upgrade checks the routing plan, restarts the application workers and
restarts Zeek only if active. Expect a brief capture gap and a new sign-in.
The installer checks for a fresh running status and successful snapshot publication
when restarting Zeek. Failed checks restore application files. Routing stays up.
The new SQLite table is additive and remains on disk after file rollback.

## Shared code

- BroDetect and the passive reader share counter checks, UDP byte recovery,
  DNS answer limits and cumulative byte subtraction. Ubuntu skips the appliance
  speed ceiling and handles IPv6 UDP header size separately.
- DNSTool supplies the DNS key format. The bounded in-memory cache requires a
  client IP, MAC, answer IP and valid TTL capped at one hour. Conflicting names
  suppress new hints. Direct UID evidence wins. No external enrichment is used.
- FlowTool, FlowAggrTool and FlowAggregationSensor share directional traffic,
  merging and interval calculations with the local archive. IPv6 device attribution
  requires a known LAN neighbor address and matching MAC. IPv6 routing is unchanged.

## Accounting and checks

The first open groups retained records by last activity in one transaction.
Older traffic cannot be reconstructed. Each connection counts once when first
recorded. Later cumulative updates add only positive byte differences in the
hour of the latest activity. An update spanning several hours is credited to
its ending hour. Capture gaps and Zeek sampling limits can leave totals incomplete.

A local synthetic comparison used 500,000 projected TLS connections. Page 5,000
returned 100 rows and the totals counted 500,000 connections. Indexed SQLite
used 332 MiB on disk. One Redis 7.2.7 sorted set used 197 MiB of additional RAM.
These measure different resources. SQLite remains the only detailed archive.

Tests cover migration, duplicate and late updates across midnight, IPv6,
DNS isolation, dashboard controls and offline startup. Simulated upgrades
rejected a changed routing plan and rolled back on stale capture and API failure.
On Ubuntu, check `systemctl is-active firewalla-zeek firewalla@api`, generate
Wi-Fi traffic and check **Flows → Traffic totals** before and after reboot.
