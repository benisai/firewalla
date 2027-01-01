# Phase 7 — DNS, Ad Block, SafeSearch/Family and report data

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Wire the reused AdBlock screen/reports/exclusions, SafeSearch toggle and DNS
host entry screen to Firewalla `/v1/adblock` and `/v1/localDns` endpoints.

## What changed

### Feature gate

- `getOpenwrtFeatureStatus` returns installed status for Firewalla without
  running LuCI/SSH feature probes: `adblock` and `sqm` are reported available;
  other OpenWrt-only features are reported unavailable on Firewalla.

### Ad Block settings and SafeSearch

- `fetchAdblockSettings` maps Firewalla `/v1/adblock` status:
  - `default` → `enabled`
  - `familyStatus.safeSearch.default` → `safeSearch`
  - Firewalla subscription ids → `selectedFeeds`
  - `active` + `live` → `serviceStatus`
  - reports enabled (Firewalla always exposes local DNS stats)
- `saveAdblockSettings` posts:
  - `{"action":"default","value":"on|off"}` for Ads blocking
  - `{"action":"safeSearch","mac":"default","value":"on|off"}` for SafeSearch
- Named OpenWrt feed checkboxes are not mapped to Firewalla's URL-based
  subscriptions; feed-only changes currently post the current defaults and
  do not change Firewalla subscription entries.

### Ad Block reports and exclusions

- `fetchAdblockReport` calls `dnsLogs` and `GET /v1/adblock`, builds the
  existing report text protocol (summary, pagination, 24h hour buckets and
  request rows) and returns the existing `AdblockReport` model.
- `setAdblockReportBackend` is a no-op for `tcpdump` and rejects `dnsmasq`
  with a clear message on Firewalla.
- `fetchAdblockExclusions` reads per-device DNS policy states; devices with
  state `off` are shown as excluded.
- `saveAdblockExclusions` posts `device ... off` for newly excluded MACs and
  `device ... inherit` for removed exclusions (resolver fields are validated
  but Firewalla's bypass uses its own resolver policy).

### Local DNS host entries

- `fetchDnsHostEntries` maps `/v1/localDns` records into existing
  `OpenwrtDnsHostEntry` rows (`firewalla:<index>` section).
- `saveDnsHostEntry` adds records with `index: null`; editing an existing
  record deletes its index and adds the updated record with the new revision.
- `deleteDnsHostEntry` removes the record by index using the current revision.
- Errors returned by Firewalla (`error` field) surface as `StateError`.

## Tests

- Extended `test/firewalla_app_state_test.dart` HTTP fixture with stateful
  `/v1/adblock` GET/POST (`default`, `safeSearch`, `familyStatus`, `device`,
  `dnsLogs`) and `/v1/localDns` GET/POST handlers.
- Added tests for local DNS add/edit/delete, AdBlock feature gate/settings,
  report conversion/search, backend restrictions and exclusions mapping.

## Verification

```bash
cd openwalla-APK
flutter analyze
flutter test test/firewalla_app_state_test.dart \
  test/adblock_report_api_test.dart \
  test/adblock_screen_test.dart \
  test/adblock_exclusions_service_test.dart
```

## Not done yet

- Firewalla feed subscriptions (URL-based) need their own UI/API mapping.
- DNS Logs screen, DoH provider screen and a dedicated Family screen are not
  present in the reused app UI yet.
- Geo-blocking remains mapped through Firewalla custom rules geography work.
