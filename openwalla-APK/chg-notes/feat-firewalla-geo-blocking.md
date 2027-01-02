# Feature — Firewalla Geo-Blocking wiring

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Wire the APK Geo-Blocking screen to the existing Firewalla local custom-rules
API. OpenWrt banIP behavior remains unchanged. No Firewalla server scripts were
modified.

## Changes

### AppState

- Added Firewalla geo-blocking models (`GeoBlockingScope`, `GeoBlockingRule`,
  `GeoBlockingState`).
- `fetchFirewallaGeoBlocking` reads `policies.custom`, `catalog.countries`,
  `catalog.regions`, LAN/group/approved scopes, and saved names from the
  Firewalla snapshot.
- `saveFirewallaGeoBlocking` posts:
  - `{revision, scope, geography, targets}` for geographic list updates.
  - `{revision, uids, operation: 'disable'}` when protection is paused.

### Geo-Blocking screen

- Firewalla bypasses the OpenWrt banIP feature gate.
- New Firewalla UI matching the local web app model:
  - **Apply to** selector: Firewall, groups, LAN devices, approved offline
    devices.
  - **Country / Region** selector.
  - Protection switch with Pending state.
  - Country/region picker with search, clear, and selected chips.
  - Apply changes confirmation with scope coverage text.
  - Rule status: active/total rules for selection, empty-group note, and total
    custom rules out of 128.
  - GeoIP data and rule priority expandable note.
- Removed SSH console/banIP status flow on Firewalla.

## Tests

- Added `test/firewalla_geo_blocking_screen_test.dart` for feature-gate bypass,
  target selection/apply, pause/disable, region switching, scope switching, and
  narrow large-text layout.
- Extended `test/firewalla_app_state_test.dart` for catalog/scopes, geographic
  list edit payloads, bulk disable, and rule state refresh.

## Version

Bumped to `1.0.624+526` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
