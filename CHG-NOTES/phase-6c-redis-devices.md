# Phase 6C — Redis device management

FireMain now uses shared Firewalla HostTool methods for address ownership, hash
writes, timestamps and activity indexing. Host, HostManager, Discovery and the
IPv6 and offline sensors share local helpers with Ubuntu. No pairing or cloud
client is loaded. The network snapshot keeps its 45-second lifetime.

| Redis DB 0 key | Contents | Expiry after refresh |
|---|---|---|
| host:mac:MAC | Identity, addresses, first and last activity, optional name | 365 days |
| host:ip4:IP | IPv4 assignment and owner | 30 days |
| host:ip6:IP | IPv6 owner and timestamps | 4 days |
| host:active:mac | MACs scored by last activity or first discovery | Scores older than a year are pruned |

FireMain uses validated LAN leases and neighbors. An ARP fallback never marks
a device reachable. Passive IPv6 observations attach up to eight addresses to
an existing LAN MAC. IPv6 forwarding stays blocked. Device history is separate
from live flow attribution and automatic approval. The dashboard looks back
seven days across the latest 512 index entries.

## Upgrade

Run `sudo bash install-firewalla-ubuntu.sh --devices` with the current bundle.
Use a dedicated local Redis database. The installer refuses an existing host
index without the standalone ownership marker. Existing aliases are copied
as each device is observed. The old name hash stays synchronized for rollback.
Blocks, approvals and quarantine stay in their existing policy files.

The installer compares routing plans and checks the new FireMain snapshot.
Failed health checks roll back application files. Redis records remain in place.
Disk durability follows the local Redis persistence configuration. The installer
does not change Redis save intervals, enable AOF or flush data.

## Verification

The packaged suite passed 94 tests. A temporary Redis 7.2.7 server on a Unix
socket passed save and restart, address reassignment and rename tests.
512 synthetic dual-stack records added about 0.51 MiB of Redis memory in this
test. A simulated Phase 6B upgrade checked foreign-index rejection, plan mismatch,
failed health checks, rollback and success. Live Ubuntu reboot and original
appliance integration remain unverified.
