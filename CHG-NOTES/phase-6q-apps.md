# Phase 6Q — Application and category blocking

Upgrade a confirmed 6P router with `sudo bash install-firewalla-ubuntu.sh --apps`. Interactive
setup includes the same device controls. No new block is enabled by default.
See [dashboard instructions](../standalone/DASHBOARD.md#application-and-category-blocking).

## Local catalog

| Category | Applications |
| --- | --- |
| Streaming | YouTube, Netflix, Twitch, Spotify, Disney+ |
| Social media | Instagram, Facebook, TikTok, Reddit, X / Twitter, Snapchat |
| Gaming | Roblox, Steam, Epic Games, Minecraft |
| Messaging | Discord, WhatsApp, Telegram |
| Shopping | Amazon Shopping, eBay, Etsy |

## Implementation

- Extracted the domain matcher shared with Firewalla CategoryMatcher and packaged the
  AppTimeUsageSensor domain definitions for YouTube and Netflix, including exclusions.
  The remaining definitions and seed hosts are maintained locally in `standalone/apps.js`.
  No Encipher or Firewalla cloud category feed is needed.
- Reused the authenticated Rules editor, group UIDs, PolicyCore app_block action, existing
  domain resolver, timer, persistence and firewall transaction. Address sets are deduplicated
  per rule. Existing higher-priority exceptions and pauses remain in force.
- The scheduler can read the local Zeek snapshot via the firewalla-flows group. Only matching
  hostnames observed from a covered MAC are candidates for additional lookups. The router
  independently resolves them on its configured DNS path. Flow IPs are never installed directly.
  With no recent snapshot, bundled hostnames still work.
- Additional names expire after 30 minutes without observation. Limits include eight extra
  names per rule, 32 extra names overall, 16 A records per name and a separate 65,536-match
  expansion budget for app rules. For large groups, narrow the selected apps or reduce membership if the budget is exceeded.
  The UI displays DNS coverage. Coverage does not guarantee complete app detection.
- The installer accepts the known 6P scheduler service during upgrades and backs it up for rollback.

## Verification

154 packaged tests passed. The simulated 6P upgrade installed the catalog and scheduler.
Loopback dnsmasq with a synthetic Netflix flow produced three expected MAC-scoped streaming drops.

On Ubuntu, try a YouTube block on the Pixel with mobile data off. Compare another client, then
test group membership changes and check `sudo iptables -nvL FIREWALLA_POLICY`. Verify after
reboot and test unrelated sites for shared-address effects. Disable the test rule when done.
