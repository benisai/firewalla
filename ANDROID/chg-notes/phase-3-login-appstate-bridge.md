# Phase 3 — Firewalla login, `AppState` bridge and Dashboard/Notifications data

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Connect the existing design system and screens to a Firewalla session without
removing any screen or breaking the OpenWrt path. This phase wires the
administrator-key login, snapshot/resources/quality/alerts data, notifications,
speed samples and device lists underneath the current UI.

## What changed

### Login UI (existing layout preserved)

- `lib/screens/login_screen.dart`
  - Added an `OpenWrt` / `Firewalla` segmented backend selector inside the
    existing login card.
  - Firewalla mode hides the OpenWrt user field/help button and relabels the
    password field as **Administrator key** with a key icon.
  - Saved Firewalla profiles prefill the address and administrator key.
  - Login passes `RouterBackendType.firewalla` to `AppState.login`.
  - Default remains OpenWrt; existing screens/tests keep the same layout.

### `AppState` Firewalla session

- `lib/state/app_state.dart`
  - Added `_loginFirewalla`, Firewalla branches in `login`, `tryAutoLogin`,
    `logout`, `sysauth` and `isFirewallaSelected`.
  - Creates/updates a Firewalla router profile (`backendType`, `adminKey`).
  - HTTP/HTTPS protocol fallback and friendly error messages (wrong key,
    timeout, unreachable, untrusted certificate).
  - Session keepalive timer every 60 s; cancelled on logout/dispose.
  - Skips OpenWrt-only SSH ACL checks, throughput/system-info timers, LuCI
    statistics preload and public-IP shell lookup while using Firewalla.
  - Firewalla dashboard loader reads snapshot, resources, quality and alerts;
    maps them into the existing `dashboardData` contract (`boardInfo`,
    `sysInfo`, `interfaceDump`, `pingSamples`, `deviceCount`,
    `notificationCount`, `rulesCount`, `quarantinedMacs`).
  - Device lists use snapshot devices and preserve blocked / quarantined /
    online / offline state through existing `Client` objects.
  - Notifications map `/v1/alerts` into existing `OpenwallaNotification`
    objects (category, severity, title/details/metadata, archived state) and
    wire archive / archive-all / unread count to `POST /v1/alerts`.
  - Network performance and speed screens read `/v1/quality` and `/v1/speed`
    through existing `PingMonitorSample`, `SpeedtestMonitorSample` and
    `NetworkMonitorSettings`.

### Firewalla API helpers

- `lib/services/firewalla_api.dart`
  - Added endpoint wrappers for bandwidth, traffic, app usage, diagnostics,
    updates, reboot, storage, security events, administrators, hosts, flows
    and host actions (`rename`, `internet`, `quarantine`, `schedule`,
    `approve`, `revoke`).

### Tests

- `test/firewalla_app_state_test.dart`
  - Local HttpServer fixture verifies login, session cookie, dashboard
    mapping, client/device mapping, notifications mapping/archive, quality,
    speed samples, login failure and logout cleanup.
- `test/firewalla_login_screen_test.dart`
  - Widget test verifies the login screen keeps the OpenWrt default and
    switches to Firewalla administrator-key fields in the same layout.

## Verification

```bash
cd openwalla-APK
flutter analyze
flutter test test/firewalla_app_state_test.dart \
  test/firewalla_login_screen_test.dart \
  test/firewalla_models_test.dart \
  test/firewalla_client_test.dart \
  test/firewalla_router_test.dart
flutter test test/offline_router_state_test.dart \
  test/notifications_archive_ui_test.dart
```

Notes:
- `flutter analyze` is clean.
- Full suite has one pre-existing unrelated failure in
  `test/openwalla_runtime_paths_test.dart` because
  `openwrt-setup/files/openwalla-adblock-reports.sh` still defaults to
  `/tmp/openwalla-dnsmasq.log`; that file is untouched by this phase.

## Not done yet

- Live traffic chart/link summary on the Dashboard still needs `/v1/traffic`
  and `/v1/bandwidth/:name` wired into its existing widget keys.
- Offline/stale snapshot caching for Firewalla, host action UI binding,
  and remaining domains (rules, QoS, DNS/Ad Block, VPN, network config).
