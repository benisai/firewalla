# Fix — Dashboard Network card LAN counter label

**Branch:** `deekseekv4.1-Flash-1214`

## Change

- Renamed the Dashboard Network card counter from **Networks** (`1 Networks`)
  to **LAN** (`1 LAN`, `2 LAN`, etc.) for clarity alongside the physical port
  indicators.
- The count still includes VLANs (`fwv<vid>` / `firewalla_type: lan`), matching
  the existing LAN-and-VLAN counting behavior.
- Updated the metric widget key and tests to `dashboard-network-LAN`.

## Tests

- `flutter analyze` clean.
- `flutter test test/dashboard_network_panel_test.dart` — 17 tests passed.

## Version

Bumped to `1.0.623+525` and rebuilt with `./scripts/build_apk_from_copy.sh debug --apk-test`.
