# Feature — Firewalla WireGuard Client staging

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Stage the Firewalla VPN Client experience using only existing local APIs
(`/v1/wgClient` and `/v1/policy/vpn-routes`). No Firewalla server scripts or
processes were modified.

## Changes

### New Firewalla VPN Client screens

- `FirewallaVpnClientScreen` — VPN Client overview:
  - Create VPN Connection type chooser (Site to Site noted as not staged yet;
    Remote Access and 3rd-Party VPN open the WireGuard create flow).
  - Connection card with local profile name, WireGuard protocol, status
    (Connected / Error / No recent handshake / Off / Not configured).
  - Apply To row showing routing summary and opening the Apply To screen.
- `FirewallaCreateThirdPartyVpnScreen` — WireGuard protocol selection and
  Configuration options: Import Profile, Scan QR Code (noted unavailable in
  this build), and Create from scratch.
- `FirewallaCreateFromScratchScreen` — profile name and optional pasted
  WireGuard configuration; parses public fields and warns when a provider
  private key was skipped because no router import API exists yet.
- `FirewallaWireGuardClientDetailScreen` — client public key display/copy and
  Generate Client Key, Connect/Disconnect, connection status/handshake/RX/TX,
  editable tunnel IPv4/remote host/UDP port/keepalive/remote public key/IPv4
  destinations, Save Client, and IPv4-only validation.
- `FirewallaVpnApplyToScreen` — default Active VPN / Normal WAN, VPN kill switch,
  device/group routing rules, add/toggle/remove rules.
- Firewalla VPN Server overview now has a VPN Client entry card to open the new
  client screen.

### AppState / model updates

- `WireGuardClientSettings` now carries router `clientPublicKey`, `running`,
  `recent`, last handshake, RX and TX counters from `/v1/wgClient`.
- Added `generateWireGuardClientKey` (`action:key`) and
  `setWireGuardClientEnabled` (`action:enable`).
- Added per-router local profile name storage (`firewalla_wg_client_name:<id>`).
- Added `fetchFirewallaVpnRouting`, `saveFirewallaVpnRouting`,
  `fetchFirewallaVpnRoutingTargets` and `VpnRoutingSettings`/`VpnRoutingRule`
  models for `/v1/policy/vpn-routes`.
- Provider import local parsing filters to IPv4 destinations and only prefills
  public settings; private key remains a documented router API gap.

### Documentation

- Added a Firewalla Standalone WireGuard Client staging section to
  `openwalla-APK/README.md` listing what is implemented and what router APIs
  are needed later (provider import endpoint, multi-profile, DNS/MTU, IPv6,
  PSK management, key reset/delete, WAN binding, QR scanning).

## Tests

- Added `test/firewalla_wireguard_client_screen_test.dart` covering overview and
  create flows, provider config parse/private-key warning, key generation/save/
  connect, Apply To routing/kill switch/rules, and narrow large-text layout.
- Extended `test/firewalla_app_state_test.dart` for client public key/status/
  stats mapping, local profile name, key generation, enable toggle, VPN routing
  fetch/save and targets.

## Version

Bumped to `1.0.621+523` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
