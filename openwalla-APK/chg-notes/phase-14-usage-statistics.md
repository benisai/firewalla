# Phase 14 — Usage statistics, monthly usage and app usage

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Wire the existing Monthly Usage, Usage Settings and Statistics screens to
Firewalla traffic/app-usage reporting without changing their layouts.

## What changed

### Interface list and monthly usage settings

- `fetchVnstatInterfaceNames` on Firewalla returns snapshot interface names
  (loopback excluded, WAN interfaces first) so Usage Settings selects the WAN
  interface by default.
- `fetchMonthlyUsageSettings` and `saveMonthlyUsageSettings` use the existing
  per-router snapshot cache on Firewalla instead of OpenWrt UCI `dashboard`
  keys.

### Monthly usage chart

- `fetchVnstatUsageSamples` maps `/v1/traffic/:hours/interface/:name` chart
  points (`at`, `upload`, `download`) into existing `VnstatUsageSample` rows:
  - `5min` → 1h traffic chart
  - `hourly` → 24h traffic chart
  - `daily` / `monthly` → 720h traffic chart
  - applies the requested limit as a time cutoff
  - caches the resulting points per router for offline viewing
- Falls back to cached usage when offline or when the traffic request fails.

### Statistics cards

- `hasStatisticsSupport` returns true for connected Firewalla routers.
- `fetchNlbwTopDevices` maps snapshot client totals from the Firewalla
  snapshot into existing top-device usage cards.
- `fetchNlbwProtocolUsage` maps `/v1/app-usage/24/all` apps into existing
  application/protocol usage cards sorted by total bytes.

## Tests

- Extended `test/firewalla_app_state_test.dart` fixture with
  `/v1/traffic/:hours/:kind/:name` chart points and `/v1/app-usage/:hours/:device`
  apps.
- Added tests for interface ordering, monthly usage settings round-trip,
  daily/hourly sample mapping, offline-ready values, top devices and protocol
  usage ordering.

## Version

Bumped to `1.0.608+510` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
