# Phase 6J — Custom blocklist subscriptions

Run `sudo bash install-firewalla-ubuntu.sh --adblock-ui` to update Phase 6I
without rebuilding dnsmasq. To install the native fork too, use only
`--native-dns`. Both upgrades include the subscription worker and dashboard.
Sign back in and open **Ad Block → Subscriptions**. No custom feed is added
by default. Existing modes, device exemptions and allow rules carry over.

## Changes

- Native installation now checks for a failed unit before clearing its start
  limit. An inactive or unloaded unit proceeds directly to startup and verification.

- Reused Firewalla's AdblockPlugin selection functions in `sensor/adblockCore.js`,
  atomic file publication, local domain validation, list lock, DNS health
  checks and native Redis rule loader. No Firewalla cloud or Encipher dependency.
- Added an optional subscriptions mode independent of Normal. Source names,
  endpoints, enabled state, timestamps and validated domains live in the
  root-only file `/etc/firewalla/adblock/subscriptions.json`.
- Downloads go directly from Ubuntu to configured providers over HTTPS.
  The worker checks and pins a public IPv4 address, preserves TLS hostname
  verification, rejects redirects and limits transfer size and time.
  Only subscribe to providers you trust to control DNS blocking.
- The existing persistent `firewalla-adblock.timer` refreshes enabled lists
  daily with up to one hour of jitter. A failed download keeps that source's
  cache. Healthy feeds can still update. Syntax or live DNS failures roll back
  the combined rules. Bad first downloads create no subscription.
- See [formats, limits and modes](../standalone/DASHBOARD.md#blocklist-subscriptions).

## Verification

The packaged suite passed 125 tests. A live HTTPS download of 196,870 HaGeZi
domains passed local dnsmasq syntax validation and native Redis conversion.
A simulated Phase 6I upgrade checked timer enablement and dashboard probes.

On Ubuntu, check `systemctl list-timers firewalla-adblock.timer`. To exercise
the scheduled job immediately, run `sudo systemctl start firewalla-adblock.service`
and check the subscription timestamps. Verify a domain unique to a subscription
from a filtered LAN client, then pause that list and repeat after caches expire.
