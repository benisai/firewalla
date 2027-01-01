# Phase 4 — Devices, device details and new-device quarantine

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Make the existing Devices screen, Device Details page and Device Quarantine
screen work with Firewalla snapshot/host data while preserving every screen
and layout.

## What changed

### `AppState` device actions

- `fetchDeviceFirewallStateForSelectedRouter` and
  `fetchAggregatedDeviceFirewallState` return Firewalla `blocks` and
  `quarantined` MAC sets from the live snapshot instead of reading UCI
  firewall rules.
- `setClientInternetBlocked` / `_changeDeviceAccess` map to:
  - block: `POST /v1/host/:mac/internet {"blocked": true}`
  - unblock: `POST /v1/host/:mac/internet {"blocked": false}` plus
    `POST /v1/host/:mac/quarantine {"quarantined": false}` when the device was
    quarantined, so "Unblock" restores full access.
- `pauseClientInternet` maps pause/resume to the Firewalla internet endpoint
  and keeps the local paused state used by the Devices UI.
- `saveClientDeviceIdentity` maps rename to
  `POST /v1/host/:mac/name` and invalidates the devices page cache.
- `saveClientStaticIpReservation` and `hideOpenwallaDeviceRecord` now fail
  fast with clear unsupported messages on Firewalla instead of calling LuCI.

### Device Quarantine screen

- `fetchQuarantineSnapshot` / `_readQuarantineServiceState` read
  `auto.enabled` and quarantined clients from the Firewalla snapshot.
- `saveQuarantineSettings` maps to `POST /v1/policy/new-devices`, sending the
  current LAN device MACs as `known` when enabling so existing devices stay
  trusted; disabling sends an empty `known` list.
- `runQuarantineDiscovery` refreshes the Firewalla snapshot.
- `releaseQuarantinedDevice` clears quarantine and internet block through the
  existing device access path.

### Dashboard live chart

- Firewalla snapshot `links` counters now feed the existing
  `ThroughputService` (WAN links summed, per-interface history available),
  so the reused live traffic chart shows real rates without OpenWrt RPC
  polling.

### Flow provider safety

- `detectFlowProvider` returns `none` and `fetchNetifyFlowCount` returns `0`
  on Firewalla until the Flows page mapping is added, avoiding accidental
  LuCI/sqlite calls from device/dashboard flow cards.

## Tests

- Extended `test/firewalla_app_state_test.dart` with a stateful local
  Firewalla HTTP fixture covering:
  - firewall state reads (blocked/quarantined sets)
  - block, unblock, quarantine release, pause/resume
  - device rename reflected in the next snapshot
  - quarantine enable/disable + release and `/v1/policy/new-devices` payload
  - unsupported static IP / hide-record errors
- Existing Firewalla client/model and OpenWrt offline/notification tests
  remain green.

## Verification

```bash
cd openwalla-APK
flutter analyze
flutter test test/firewalla_app_state_test.dart \
  test/firewalla_login_screen_test.dart \
  test/firewalla_models_test.dart \
  test/firewalla_client_test.dart \
  test/firewalla_router_test.dart \
  test/offline_router_state_test.dart \
  test/notifications_archive_ui_test.dart
```

## Remaining for later phases

- Flows screen/pagination mapping from `/v1/flows/:target/:page`.
- Device schedule/group/Ad Block/VPN chooser actions.
- Hide or replace static IP reservation and remove-device actions where
  Firewalla has no equivalent.
