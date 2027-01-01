# Phase 2 — Core Firewalla models and mock fixture

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Add typed Firewalla data models and a local mock fixture while keeping all
existing Openwalla screens and OpenWrt code untouched. These types are the
bridge between Firewalla API responses and the screen-facing models used by
`AppState` in the next phase.

## What changed

### New models

- `lib/models/firewalla_snapshot.dart`
  - `FirewallaDevice` with `displayName`, `isActive`, byte totals, last-seen
    timestamp, raw JSON and `toClient()` conversion into the existing
    `Client` model.
  - `FirewallaInterface` and `FirewallaLink`.
  - `FirewallaSnapshot` parsing snapshot JSON plus `blocks`, `quarantined`,
    `auto.pending`/`auto.approved` and policy rule count.
  - `toClients()` maps Firewalla devices to existing `Client` objects,
    preserving blocked/quarantined/online/offline state.
- `lib/models/firewalla_quality.dart`
  - `FirewallaQualitySample`, `FirewallaQualityConfig`, `FirewallaQuality`
    parsing timestamped latency/loss/DNS samples from `/v1/quality`.

### API additions

- `FirewallaApi.snapshot()` returns typed `FirewallaSnapshot`.
- `FirewallaApi.qualityData()` returns typed `FirewallaQuality`.

### Mock fixture

- `lib/services/firewalla_mock.dart`
  - Local sample data mirroring the standalone API:
    - 4 devices (2 online, 1 blocked, 1 quarantined/offline)
    - interfaces/links
    - CPU/memory/load resources
    - 48 quality samples
    - 4 notifications with 1 archived/read item
  - Can be used by tests and reviewer mode without a router.

### Tests

- `test/firewalla_models_test.dart`
  - Snapshot parsing, device/state conversion to existing `Client` model,
    quality parsing and mock fixture coverage.

## What did not change

- No screens, widgets, navigation, state or OpenWrt service code were removed
  or modified.
- Existing app tests remain in place.

## Verification

```bash
cd openwalla-APK
flutter analyze
flutter test test/firewalla_models_test.dart test/firewalla_client_test.dart \
  test/firewalla_router_test.dart test/router_profile_backup_test.dart
```

Results:
- `flutter analyze` — no issues.
- Targeted tests — all 13 passing.

## Next phase

- Wire Firewalla login into the existing login/router management UI.
- Add Firewalla branches inside `AppState` for snapshot/dashboard, devices,
  notifications and network performance, reusing existing screen models and
  layouts.
