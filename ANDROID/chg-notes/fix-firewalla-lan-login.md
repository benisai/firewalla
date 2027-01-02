# Fix — Firewalla LAN web login

**Branch:** `deekseekv4.1-Flash-1214`

## Problem

Login to a Firewalla standalone router through the LAN web listener
(`http://<lan-gateway>/`, port 80) failed even with the correct administrator
key.

The Firewalla LAN proxy (`standalone/lan-web.js`) differs from the direct
loopback FireApi:

- POST requests must include an `Origin` header matching
  `http://<lan-gateway>` (the proxy rejects POSTs without it with 403).
- The proxy rewrites the session cookie from `firewalla_session` to
  `firewalla_lan_session` (or `firewalla_wan_session` for WAN access), and
  expects that rewritten cookie back on subsequent requests.

`FirewallaClient` was omitting `Origin` and only accepting/persisting the
`firewalla_session` cookie name, so login failed or subsequent requests were
unauthenticated.

## Fix

- `lib/services/firewalla_client.dart`
  - Sends an `Origin` header matching the selected router address/scheme on
    all requests (including login/keepalive/logout).
  - Accepts and persists `firewalla_session`, `firewalla_lan_session` and
    `firewalla_wan_session` cookies returned by `POST /v1/session`.
  - Falls back from an HTTPS preference to plain HTTP when the LAN endpoint
    only serves HTTP (symmetric with the existing HTTP→HTTPS fallback).
  - Adds clearer 403/404 login error messages pointing to the LAN gateway
    address and local web access.
- `android/app/src/main/AndroidManifest.xml`
  - Enables cleartext traffic for the local HTTP router/LAN API.
- Tests (`test/firewalla_client_test.dart`)
  - Added LAN proxy test verifying `Origin`, `firewalla_lan_session` cookie
    storage, subsequent authenticated GETs and logout cookie.
  - Added HTTPS→HTTP fallback test.

## APK

Rebuilt with the repository helper:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```

Updated output (version bumped to `1.0.605+507`):
`APK-TEST/openwalla-test-v1.0.605-arm64-v8a.apk`
(and `dist/apk/openwalla-debug-*.apk`).

## Login tips

- Choose **Firewalla** on the login screen.
- Enter the Firewalla LAN gateway address (for example `192.168.1.1`) with no
  port and no `https://` (the app now falls back to HTTP if needed).
- Enter the Firewalla **administrator key** in the key field.
