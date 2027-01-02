# Phase 1 — Firewalla backend foundation

**Branch:** `deekseekv4.1-Flash-1214`  
**Commit:** `3b2db83d3` — `Phase 1: add Firewalla backend foundation alongside existing screens`

## Goal

Add the Firewalla standalone backend foundation **without deleting or rewriting
the existing Openwalla screens/UI**. The UI must stay reusable; OpenWrt/LuCI
data access is replaced underneath it in later phases.

## What changed

### Existing `Router` model (`lib/models/router.dart`)

- Added `RouterBackendType` enum:
  - `openwrt` (default, preserves existing profiles/tests)
  - `firewalla`
- Added optional `backendType` and `adminKey` fields.
- JSON round-trip persists both fields only when needed, so old OpenWrt profile
  backups remain compatible.
- `copyWith` preserves/updates both fields.

### Router profile import/export (`lib/services/router_service.dart`)

- Import now reads `backendType` and `adminKey`.
- OpenWrt imports still require username; Firewalla imports require an
  administrator key and allow an empty username.
- Existing OpenWrt router creation and tests are unchanged.

### New Firewalla foundation files

- `lib/models/firewalla_router.dart`
  - Standalone Firewalla router profile with `id`, `name`, `address`,
    `adminKey`, `useHttps`, `lastKnownHostname`, JSON conversion and URI
    helpers.
- `lib/services/firewalla_client.dart`
  - Firewalla local HTTP client:
    - `POST /v1/session` with `{"key": adminKey}`
    - `firewalla_session` cookie extraction and `Cookie` header
    - `X-Firewalla: 1` and JSON content type on POST
    - HTTP with HTTPS fallback
    - self-signed certificate prompt via existing `HttpClientManager`
    - `/v1/session/keepalive` and `/v1/session/logout`
    - typed `FirewallaAuthException` and `FirewallaApiException`
    - friendly timeout/connection/certificate errors
- `lib/services/firewalla_api.dart`
  - Initial endpoint wrappers: snapshot (`/dashboard/json/stats.json`),
    resources, system status, quality, alerts list/mark.
  - Generic `get`/`post` for later endpoint groups.

### Tests added

- `test/firewalla_router_test.dart`
  - Router JSON round-trip and URI construction.
- `test/firewalla_client_test.dart`
  - Real local `HttpServer` fixture verifying login key/header, cookie reuse,
    stats fetch, alert POST headers/body, logout, and wrong-key auth error.

## What did not change

- No existing screens, widgets, design-system files or OpenWrt controls were
  deleted.
- Existing OpenWrt login/auth/data paths remain operational.
- OpenWrt router profile tests and existing UI tests remain intact.

## Verification

```bash
cd openwalla-APK
flutter analyze
flutter test test/router_profile_backup_test.dart test/firewalla_client_test.dart test/firewalla_router_test.dart
```

Results:
- `flutter analyze` — no issues.
- Targeted tests — all passing.

## Notes / next phase

- Login UI selection between OpenWrt and Firewalla and `AppState` Firewalla
  login/data mapping are next; screens should be reused and adjusted only where
  the data binding differs.
- Firewalla mock fixture and offline snapshot caching continue in later phases.
