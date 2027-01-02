# Fix — Firewalla Dashboard Network card interface and network counts

**Branch:** `deekseekv4.1-Flash-1214`

## Problem

The Dashboard Network card did not show the real interface ports on Firewalla
(no Ethernet port icons), and its Networks count missed Firewalla VLAN
networks (`fwv<vid>`). Wi-Fi remains unchanged for now.

## Fix

- Firewalla snapshot dashboard mapping:
  - Builds `ethernetPorts` from real snapshot interfaces (lan/wan), excluding
    `fwv*` VLANs and virtual/tunnel/loopback interfaces.
  - Adds `firewalla_type` to interface dump rows so the network panel uses the
    authoritative snapshot type.
- `DashboardNetworkPanel`:
  - Counts `firewalla_type == lan` interfaces, including VLANs (`fwv20`),
    while excluding WAN/unassigned interfaces.
  - Falls back to recognizing `fwv<vid>` names for older payloads.
  - Real interface port labels display as `LAN (name)` / `WAN (name)`.
- Mock fixture now includes a `fwv20` LAN VLAN interface for reviewer/tests.

## Tests

- Firewalla AppState test verifies:
  - 3 snapshot interface rows including `fwv20` with `firewalla_type: lan`
  - `ethernetPorts` contains only the 2 real interfaces (`lan0`, `wan0`).
- `DashboardNetworkPanel` test verifies Firewalla real interfaces show 2 port
  icons and Networks counts LAN + VLAN (`2 Networks`).

## Version

Bumped to `1.0.617+519` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
