# Phase 10 — Firewalla offline snapshots, recovery and unsupported-feature UX

**Branch:** `deekseekv4.1-Flash-1214`

> **Status: ON HOLD** — dual OpenWrt/Firewalla setup stays in the APK while
> additional real-router testing is performed. OpenWrt cleanup/deletion is
> intentionally deferred.

## Goal

Finish offline/session-expiry UX around the reused screens and make OpenWrt-only
feature gates clear on Firewalla without deleting the shared UI or breaking the
existing OpenWrt fallback/tests.

## What changed

### Firewalla offline snapshot cache

- Successful Firewalla dashboard loads now persist:
  - `dashboard` section (dashboard contract: devices count, notifications,
    rules count, quarantined MACs, interface dump, ping samples, etc.)
  - `devices` section (encoded `Client` list)
  using the existing per-router `RouterSnapshotCache`.
- `fetchClientsForSelectedRouter` also refreshes the cached `devices` section.
- `openOfflineSnapshot` clears the Firewalla session/keepalive as well as the
  OpenWrt session so offline viewing works for Firewalla profiles.
- When a Firewalla dashboard refresh fails and no live dashboard is in memory,
  the app restores the cached snapshot and opens the existing offline snapshot
  banner instead of showing a blank error.

### Session expiry recovery

- Auth expiry / request failure with an existing dashboard marks the dashboard
  as connection-lost/saved-data and keeps the last live data visible with the
  existing reconnecting banner.
- `retryDashboardConnection` has a Firewalla branch that re-authenticates with
  the saved administrator key, refreshes the keepalive/session, retries the
  dashboard and clears offline flags on success.
- Offline retry from the banner now passes `backendType` and the saved
  Firewalla administrator key (instead of the OpenWrt password) to `login`.
- Failed reconnect while offline preserves the offline snapshot state.

### OpenWrt-only feature gates

- `OpenwrtFeatureGate` detects a Firewalla-selected router and, for features
  without a Firewalla mapping, shows a clear "not available on this Firewalla
  router through the local standalone API" card instead of offering an
  SSH/package install prompt.

## Tests

- Added tests to `test/firewalla_app_state_test.dart` for:
  - dashboard/devices snapshot persistence and `openOfflineSnapshot` restore
  - expired session cookie preserving dashboard data and reconnecting through
    `retryDashboardConnection` with the saved administrator key.

## Verification

```bash
cd openwalla-APK
flutter analyze
flutter test test/firewalla_app_state_test.dart \
  test/firewalla_login_screen_test.dart \
  test/offline_router_state_test.dart
```

## Deferred cleanup

- The OpenWrt/LuCI/UCI/SSH service layer, `openwrt-setup/` helpers and
  OpenWrt-only screens are intentionally left in place for now: unported
  screens (Tor, Tailscale, package manager, router setup, Wi-Fi radio setup,
  etc.) still reference them, and keeping the existing OpenWrt tests/app path
  green is required by the roadmap's incremental migration strategy.
- Removing those dead paths is the final cleanup step once the remaining
  screens are either ported or retired.
