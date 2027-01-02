# Phase 16 — Static IP reservations and advanced API wrappers

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Finish the Device Details static IP action on Firewalla and add the remaining
local API wrappers for future network/VPN screens.

## What changed

### Static IP reservations

- `saveClientStaticIpReservation` now maps to `/v1/addressing` on Firewalla:
  - reads current revision, reservations and active non-WAN `links`
  - adds `{lan, mac, ip}` reservation records for the device MAC
  - updates by removing the existing reservation and adding the new one
  - removes the reservation when static IP is disabled
  - validates MAC/IP and surfaces Firewalla `error` responses
- Added a per-session static IP overlay map loaded at login and refreshed after
  reservation changes / snapshot client refreshes; `_applyFirewallaStaticIps`
  overlays reservation addresses onto `Client.staticIpAddress` so Device
  Details shows the saved IP.
- Cleared the overlay on logout.

### API wrappers

Added `FirewallaApi` wrappers for:

- `addressing()` → `/v1/addressing`
- `nat()` → `/v1/nat`
- `ipv6()` → `/v1/ipv6`
- `wgSite()` → `/v1/wgSite`
- `openvpn()` → `/v1/openvpn`
- `vpnRoutes()` → `/v1/policy/vpn-routes`

## Tests

Extended `test/firewalla_app_state_test.dart` fixture with stateful
`/v1/addressing` GET/POST handling and tests for add/update/remove static IP
reservations, overlay onto clients, and invalid IP rejection.

## Version

Bumped to `1.0.610+512` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
