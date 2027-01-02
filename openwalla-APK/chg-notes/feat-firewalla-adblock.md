# Feature — Firewalla AdBlock wired to local web UI API

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Replace the OpenWrt-style Firewalla AdBlock screen with the existing Firewalla
local `/v1/adblock` API used by the local web UI. OpenWrt AdBlock behavior stays
intact except the Safe Search card is removed from AdBlock.

## Changes

### Firewalla AdBlock models and AppState

- Added `FirewallaAdblockState`, subscriptions, statistics, top domains, recent
  matches, device hits and list page models.
- Added Firewalla AdBlock methods:
  - `fetchFirewallaAdblockState`
  - `setFirewallaAdblockMode` (`off/local/subscriptions/normal` →
    `disable/local/subscriptions/enable`)
  - `setFirewallaAdblockOption` (`default/protect/encrypted`)
  - `setFirewallaAdblockDeviceOverride` (`on/off/inherit`)
  - `fetchFirewallaAdblockList`, `add/remove/decideFirewallaAdblockDomain`
  - subscription `subscribe/pause/resume/refresh/unsubscribe`
  - `updateFirewallaAdblockLists`, `resetFirewallaAdblockStats`
  - busy polling while commands run and `lastError` surfacing.

### Firewalla AdBlock screen

- Firewalla now shows four sections matching the local web UI:
  - **Overview**: mode selector, filtering/reboot/error status, block rules,
    24h/7d estimates, native/capture source, DNS settings (`default`,
    `protect`, `encrypted`), Clear statistics, DNS Logs, top domains and recent
    matches with Allow action.
  - **Devices**: search, 24h hits and per-device Inherit / On / Off overrides.
  - **Blocklists**: Block / Allow / HaGeZi Normal / subscription list picker,
    search, pagination, add domain, remove/allow actions.
  - **Subscriptions**: add name + direct HTTPS URL, list metadata, Browse,
    Refresh, Pause/Resume, Remove, Update lists, limits note.
- OpenWrt feed checkboxes and `Block Ads` default-toggle behavior are not shown
  on Firewalla.
- **Safe Search card removed from AdBlock** (was OpenWrt-specific and not part
  of the local web UI AdBlock page). Safe Search API/model support is retained
  for a future Family/Parental location.

### Exclusions

- Existing Exclude Devices remains for OpenWrt; Firewalla uses the new Devices
  section for three-state overrides.

## Tests

- Added `test/firewalla_adblock_screen_test.dart` covering overview, mode
  change, DNS settings, device override, blocklist add, subscriptions, and
  narrow large-text layout.
- Extended `test/firewalla_app_state_test.dart` for Firewalla AdBlock state,
  mode mapping, settings, overrides, list edits, subscriptions, update and
  reset.
- Updated `test/adblock_screen_test.dart` for removal of the Safe Search card
  while preserving OpenWrt AdBlock coverage.

## Version

Bumped to `1.0.625+527` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
