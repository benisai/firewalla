# Feature — Firewalla WireGuard Server screen

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Add a dedicated Firewalla VPN Server experience using only the existing local
WireGuard API (`/v1/wgServer`). No Firewalla server scripts or processes were
modified.

## Changes

### New Firewalla VPN Server screens

- `FirewallaVpnServerScreen` — VPN Server overview:
  - WireGuard card with enable/disable switch and live status
    (`Not set up`, `Off`, `Running`, or `Enabled · not running`).
  - Setup row showing the client count and opening the setup page.
- `FirewallaWireGuardSetupScreen` — WireGuard Setup page:
  - **1. Server Setup**: DDNS / Public Endpoint, IPv4 Address (WAN interface
    from snapshot), UDP Port, Setup status.
  - **2. App Installation**: WireGuard App install guide link.
  - **3. Client Setup**: client list with tunnel IP/access, client details sheet
    with last handshake/RX/TX, Download Config, Copy Config, Revoke Client, and
    Add a Client.
- Dashboard VPN shortcut on Firewalla now opens the new VPN Server screen and
  is labelled `VPN Server`; OpenWrt keeps the existing `VpnScreen`.

### AppState / model updates

- `WireGuardServerSettings` now carries `endpoint`, `running`, `lanNetwork` and
  `dns` from the Firewalla server response.
- Saving Firewalla server settings now sends the editable public endpoint.
- `fetchFirewallaWanIpv4()` reads the WAN interface IPv4 address from the
  snapshot for the read-only IPv4 Address row.
- `WireGuardServerProfile` now carries peer `internet`, last handshake, RX and
  TX counters, plus an `accessLabel`.
- Firewalla profile generation uses the API-provided main LAN network and DNS,
  defaults internet clients to IPv4 `0.0.0.0/0`, and supports the
  `<WAN address>` endpoint placeholder when no endpoint is configured.
- Revoking a Firewalla client now also removes its locally stored client key
  metadata from secure storage.
- Server profiles can be downloaded/copied only when the local private key is
  available; clients created on another device show an explanatory note.

### Local API gaps noted

- No local DDNS API: the setup row uses the existing `endpoint` field for a
  user-provided hostname or IPv4; automatic Firewalla DDNS is unavailable.
- No public IPv4 lookup API: the IPv4 row shows the WAN interface address from
  the snapshot, which may be private behind NAT.
- No Reset WireGuard VPN or server-key rotation action: omitted from the UI for
  now.
- No server-side client private key generation API: the APK generates the
  client keypair locally and stores the config metadata on the device.

## Tests

- Added `test/firewalla_wireguard_server_screen_test.dart` covering overview,
  setup page, server toggle validation, endpoint/port edits, Add a Client,
  client details/revoke, and narrow large-text layout.
- Extended `test/firewalla_app_state_test.dart` for endpoint/running/lan/dns,
  WAN IPv4, profile stats/access/IPv4 allowed IPs, endpoint save, and secure
  storage cleanup on revoke.

## Version

Bumped to `1.0.620+522` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
