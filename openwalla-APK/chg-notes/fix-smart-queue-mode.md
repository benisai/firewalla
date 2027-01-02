# Fix — Cleaner Firewalla Smart Queue screen with Default / Speed mode

**Branch:** `deekseekv4.1-Flash-1214`

## Background

- **Original Firewalla code:** `net2/HostManager.js` only checks
  `Constants.QOS_MODE_ADAPTIVE` (`"adaptive"`) for app-level QoS bandwidth
  limits; otherwise app QoS is set to max speed. The repository does not
  contain the original mobile app screen assets.
- **Local web UI:** Smart Queue (`/v1/policy/qos`) has Enable, Download/Upload
  Mbps line rates, and device/group limits (upload, download, priority). It has
  no mode selector.
- **APK before this change:** reused the OpenWrt SQM editor with WAN interface,
  kbps fields, Queueing Discipline, Queue Setup Script and hidden diagnostics.

## Changes

### Firewalla Smart Queue screen

- OpenWrt SQM editor remains unchanged for OpenWrt routers.
- Firewalla now uses a clean AdBlock-style card layout:
  - **Smart Queue** switch card with immediate enable/disable save.
  - **Mode** card and modal sheet with **Default** and **Speed** options.
  - **Line Speed** card with **Download (Mbps)** and **Upload (Mbps)** fields
    and a **Save & Apply** button.
- Firewalla no longer displays OpenWrt-only fields (network interface,
  qdisc, script, diagnostics).

### AppState / local storage

- `fetchFirewallaQosMode` / `saveFirewallaQosMode` persist the selected
  Default or Speed mode on-device per router.
- Firewalla Smart Queue still saves `{revision, enabled, upload, download,
  rules}` to `/v1/policy/qos` and preserves existing device/group rules.

## API gap

The standalone local API `/v1/policy/qos` does **not** expose a queue `mode`
field — its validator only accepts `revision`, `enabled`, `upload`, `download`
and `rules`. Sending `mode` would be rejected. The mode choice is therefore
saved only on the APK/device for now, and the mode sheet notes this in the UI.
No Firewalla server scripts or processes were modified.

## Tests

- Added `smart_queue_firewalla_test.dart` covering the clean Firewalla layout,
  Default/Speed mode sheet, immediate toggle + Mbps save, validation, and
  narrow/large-text layout.
- Updated OpenWrt Smart Queue fake state for the new router check.
- Extended Firewalla AppState test to cover on-device mode persistence and to
  confirm `mode` is not sent to `/v1/policy/qos`.

## Version

Bumped to `1.0.619+521` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
