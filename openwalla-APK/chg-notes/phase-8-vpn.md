# Phase 8 — WireGuard server and client VPN screen mapping

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Keep the existing VPN screen (WireGuard server/client panels) and map its data
layer to Firewalla `/v1/wgServer` and `/v1/wgClient` where the local API
exposes equivalent state.

## What changed

### Feature gate

- `getOpenwrtFeatureStatus` now reports `wireguard` as available on Firewalla
  alongside `adblock` and `sqm`.

### WireGuard server

- `fetchWireGuardServerSettings` reads `GET /v1/wgServer`:
  - `settings.revision/enabled/address/listenPort`
  - `publicKey` → configured state and displayed server public key
  - interface label `fwgs0`, default VPN address from Firewalla.
- `saveWireGuardServerSettings` posts revision-checked `save` then `enable`
  actions. Firewalla requires at least one peer before enabling; saving with
  no peers leaves the server disabled instead of failing setup.
- `fetchWireGuardServerProfiles` maps Firewalla server peers to existing
  `WireGuardServerProfile` rows, reading locally stored profile metadata
  (client private key, endpoint, DNS, allowed IPs) from secure storage.
- `createWireGuardServerProfile` generates a fresh X25519 keypair in the app
  (using `pinenacl`/TweetNaCl), sends the public key and tunnel IP to
  `/v1/wgServer` with `action: "add"`, and stores the client private key and
  profile details in secure storage for config download.
- `deleteWireGuardServerProfile` maps `firewalla:<index>` to the API
  `remove` action.

### WireGuard client

- `fetchWireGuardClientSettings` maps `GET /v1/wgClient` public settings
  (address, remote peer public key, endpoint, port, allowed IPs, keepalive,
  enabled) into `WireGuardClientSettings`. The interface private key is not
  exposed by the Firewalla API, so any locally stored display value is used.
- `saveWireGuardClientSettings` disconnects the enabled client, posts the
  public `save` fields, then re-enables when requested. The private key field
  is stored locally for UI display only.
- The VPN screen's client-save validation now skips the private-key-required
  check on Firewalla so public settings can be saved without an importable
  private key.

## Tests

- Extended `test/firewalla_app_state_test.dart` fixture with stateful
  `/v1/wgServer` and `/v1/wgClient` handlers (revision, save/enable/add/remove,
  peer-before-enable rule, disconnect-before-edit rule).
- Added tests for server setup, peer creation/config generation/delete,
  enabling after adding a peer, and client save/reconnect metadata mapping.

## Verification

```bash
cd openwalla-APK
flutter analyze
flutter test test/firewalla_app_state_test.dart \
  test/firewalla_client_test.dart \
  test/offline_router_state_test.dart
```

## Limitations

- Firewalla's local API deliberately does not accept client private keys for
  the router-initiated WireGuard client; provider configs must register the
  Firewalla router public key instead of importing a provider-generated private
  key.
- Server peer private keys are generated and held in app secure storage; if
  app storage is cleared, existing peers show without a downloadable private
  key.
- OpenVPN, WireGuard site-to-site, VPN routing/kill switch and Device Details
  VPN chooser have no existing screens in this APK and remain future work.
