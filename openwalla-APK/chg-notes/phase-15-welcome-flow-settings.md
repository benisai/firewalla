# Phase 15 — Welcome flow, flow settings and flow usage

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Remove the last OpenWrt onboarding/settings surprises from the Flows flow and
let Firewalla users open the existing Flows Settings and Flow Usage sheets
without hitting UCI/SQLite paths.

## What changed

- `shouldShowWelcomeSetup` returns false for Firewalla profiles so the
  OpenWrt component-deployment welcome wizard is not shown after login.
- `fetchFlowStatsSettings` / `saveFlowStatsSettings` on Firewalla store the
  flow preference fields (`enabled`, `pollSeconds`, `retentionHours`, local
  collector mode) in secure storage and return them to the existing Flows
  Settings dialog.
- `fetchFlowStatsUsage` maps snapshot client total download/upload bytes into
  the existing `FlowStatsUsageSummary` + per-device rows sorted by total
  traffic.

## Tests

Added Firewalla AppState test covering welcome suppression, flow settings
round-trip, and flow usage totals/device ordering.

## Version

Bumped to `1.0.609+511` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
