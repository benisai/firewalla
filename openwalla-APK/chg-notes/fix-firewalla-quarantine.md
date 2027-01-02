# Fix — Firewalla device quarantine matches local web UI APIs

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Wire the Firewalla Device Quarantine screen to the existing local APIs used by
the local web UI. No Firewalla server scripts were modified.

## Changes

### AppState / snapshot

- `fetchQuarantineSnapshot` on Firewalla now parses `auto.pending`,
  `auto.approved`, `savedNames`, and discovery errors from the dashboard
  snapshot in addition to `quarantined`.
- Extended `OpenwallaQuarantineSnapshot` with `pendingDevices`,
  `approvedDevices`, and `discoveryError`.
- Automatic quarantine baseline now matches the local web UI/server rule: only
  observed devices whose `intf` matches a LAN interface UUID and are not pending
  are sent as `known`.
- Added `approveQuarantinedDevice` (`POST /v1/host/:mac/approve`),
  `revokeQuarantinedDevice` (`POST /v1/host/:mac/revoke`), and
  `setFirewallaDeviceQuarantined` (`POST /v1/host/:mac/quarantine`).
- Fixed `releaseQuarantinedDevice` on Firewalla to clear quarantine only, so an
  independent manual internet block is preserved.

### Firewalla Device Quarantine screen

- Keeps the existing OpenWrt screen unchanged.
- Firewalla now shows:
  - Automatic Quarantine card with enable/disable confirmation.
  - Discovery failure warning when the snapshot reports one.
  - Pending / Approved / Quarantined tabs with counts.
  - Pending approvals with **Approve**.
  - Approved devices with **Revoke** confirmation.
  - Quarantined devices with **Release** and a **Quarantine** device picker for
    other LAN devices.
- Removes the OpenWrt-only scan interval/Scan button on Firewalla.

## Tests

- Added `test/firewalla_quarantine_screen_test.dart` covering pending approval,
  revoke, release, manual quarantine picker, automatic quarantine confirmation,
  discovery error, and narrow large-text layout.
- Extended `test/firewalla_app_state_test.dart` for pending/approved parsing,
  saved names, approve/revoke APIs, manual quarantine, and preserving manual
  blocks on quarantine release.
- Updated `test/protection_panel_visibility_test.dart` fake state for router
  detection; OpenWrt behavior remains covered.

## Version

Bumped to `1.0.622+524` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
