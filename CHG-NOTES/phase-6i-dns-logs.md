# Phase 6I — Local DNS Logs

Run `sudo bash install-firewalla-ubuntu.sh --native-dns` on a confirmed managed
router. This rebuilds the checksum-pinned Firewalla dnsmasq and updates the API,
worker and dashboard. No clone, Encipher or Firewalla account is needed.
The installation uses Ubuntu packages and GitHub source. Normal filtering
continues to use its public feed. Local mode uses your own lists.

## Implementation

- Extracted field parsing, label mapping and key generation from
  `sensor/ACLAuditLogPlugin.js` into shared `sensor/dnsAuditCore.js`.
- Reused the bundled Redis client and Firewalla's sorted set format for
  `audit:dns:system` and `audit:drop:system` on the existing private Unix socket.
  Each holds at most 8,192 events for roughly 60 seconds. Unique event IDs
  preserve repeated queries while deduplicating overlapping snapshots.
- The Ad Block worker validates LAN membership and imports every 15 seconds
  into `/var/lib/firewalla-adblock/dns.sqlite`. History is capped at 100,000
  events. Choose Off, 1, 3, 7 (default), 14 or 30 days. Bursts or service
  downtime may lose events. Clearing history leaves block statistics intact.
- Added authenticated DNS Logs with 25 rows per page, search, filters and
  domain actions using the existing list lock and filter activation checks.
  See [dashboard behavior](../standalone/DASHBOARD.md#dns-logs).

## Verification

Packaged tests covered browser controls, authentication, private Redis,
expiry, clearing, duplicate snapshots and failed rule activation. A simulated
6H upgrade loaded the new worker modules. Live Ubuntu verification is pending.
With cellular data disabled, use the Pixel to request an allowed domain and
a domain on the blocklist. Check the two decisions, device and timestamps
after the next import. Direct gateway probes are intentionally excluded.

Use `--stock-dns` to stop native collection and return to Ubuntu DNS. Saved
history remains subject to its retention setting.
