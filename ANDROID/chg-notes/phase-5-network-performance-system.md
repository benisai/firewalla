# Phase 5 — Network Performance, speed tests, storage/logs and system settings

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Reuse the Network Performance, Performance Settings, System Resources/Storage
and System Logs screens plus reboot/password flows against Firewalla local
endpoints.

## What changed

### Network Performance and settings

- `fetchNetworkMonitorSettings` returns the Firewalla quality target and keeps
  the locally configured latency threshold (default 100 ms).
- `saveNetworkMonitorSettings` validates Firewalla's supported probe targets
  (`1.1.1.1` / `8.8.8.8`) and updates `/v1/quality` (`enabled`, `target`,
  `minutes`), preserving the current enabled/minutes values.
- `saveDnsMonitorSettings` / `fetchDnsMonitorSettings` persist the DNS monitor
  hostname locally for Firewalla (the standalone quality probe uses a fixed
  DNS check).
- `fetchPingMonitorSamples`, `fetchSpeedtestMonitorSamples` and Recent Events
  already use `/v1/quality`, `/v1/speed` and `/v1/alerts` from Phase 3.
- Speed sample parsing now carries the Firewalla server sponsor/host label.

### Speed tests

- `runSpeedtestMonitorOnce` queues a Firewalla speed test with
  `POST /v1/speed {"run": true}` and reports a friendly error when a test is
  already running (409).
- `fetchSpeedtestMonitorSettings` / `saveSpeedtestMonitorSettings` store the
  preferred schedule locally on Firewalla (the standalone speed worker runs
  on demand only).
- Added `FirewallaApi.lanTest()` and `runLanTest(peer)` wrappers for
  `/v1/lan-test`.

### Storage, diagnostics and system logs

- `fetchSystemStorageDetails` maps `/v1/storage` disk totals/availability into
  the existing storage card model.
- `fetchSystemLogs` composes readable lines from `/v1/system/diagnostics`
  (`logs`, service rows and interface link states).
- `/v1/system/updates` and `/v1/security-events` wrappers remain available for
  future screens.

### Reboot and administrator password

- `reboot` calls `POST /v1/system/reboot {"confirm": true}` on Firewalla.
- `changeRouterPassword` calls `GET /v1/administrators` for the current
  revision, posts the password change with the saved administrator key, updates
  the saved router profile and re-authenticates with the new key.

## Tests

- Extended `test/firewalla_app_state_test.dart` HTTP fixture with
  `/v1/quality` GET/POST, `/v1/speed` GET/POST, `/v1/storage`,
  `/v1/system/diagnostics`, `/v1/system/reboot` and `/v1/administrators`
  GET/POST plus cookie invalidation after password change.
- New assertions cover settings save/validation, local DNS/speed settings,
  manual speedtest queue + conflict error, storage mount mapping, diagnostics
  log lines, reboot and password re-authentication.

## Verification

```bash
cd openwalla-APK
flutter analyze
flutter test test/firewalla_app_state_test.dart \
  test/firewalla_login_screen_test.dart \
  test/offline_router_state_test.dart
```

## Not done yet

- Dedicated monitoring enable/pause/Test now controls need to be bound to
  `/v1/quality/run` where the existing UI exposes them.
- Scheduled speed tests are stored locally; Firewalla standalone has no
  schedule endpoint for `/v1/speed`.
- CPU/memory process lists and package/system-updates screens remain for a
  later phase.
