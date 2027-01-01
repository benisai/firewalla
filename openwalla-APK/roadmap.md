# Openwalla APK Update Roadmap — Firewalla-Only Rebuild

## Decision

Yes — for a dedicated Firewalla standalone mobile client, it is cleaner to
**remove the OpenWrt/LuCI backend and reuse the Openwalla UI/design system**,
rather than maintaining two very different backends and hiding unsupported
screens with capability flags everywhere.

This is a fork of the existing Openwalla Flutter app into a Firewalla
standalone controller:

- Keep the Openwalla visual identity, app shell, widgets, themes and screens
  that map to Firewalla features.
- Remove LuCI/ubus/UCI RPC, OpenWrt setup/install scripts, SSH-based router
  provisioning, OpenWrt package management, Wi-Fi radio management and other
  OpenWrt-only behavior.
- Replace the data layer with the Firewalla standalone local API.
- Keep multiple saved **Firewalla routers** (name, address, administrator key,
  HTTPS/self-signed setting, cached snapshot).
- `openwalla-APK/` now lives inside the `firewalla` git repository, so use git
  commits on the existing branch **`deekseekv4.1-Flash-1214`** for checkpoints.
  Keep the original upstream Openwalla/OpenWrt project unchanged as the
  fallback; this copy becomes the Firewalla-focused app.

### Why this is cleaner

- One authentication model (admin key + `firewalla_session` cookie).
- One set of router models, providers and errors.
- No LuCI object/method compatibility layer.
- No per-screen capability flags for OpenWrt-only features.
- Smaller surface area, simpler tests and easier validation.
- UI work can focus on matching the Firewalla/Openwalla dashboard designs
  instead of maintaining two interaction models.

### Tradeoffs

- This is not an incremental wrapper around the current `AppState`; the
  LuCI-heavy `lib/state/app_state.dart` and `lib/services/api_service.dart`
  need to be replaced or reduced.
- OpenWrt-only screens are deleted/ported rather than preserved, so the
  original app remains the place for OpenWrt users.
- Some Firewalla features have no OpenWrt-screen equivalent (for example
  device detail actions, VPN profile chooser, Notifications archive/filter),
  so new Firewalla-native screens will be written with reused components.

---

## Target application

### Backend

The app talks only to the Firewalla standalone local API:

- Base URL: `http://<router-lan-ip>` or `https://<router-lan-ip>:<port>`
  (support self-signed certificates consistently with the old app).
- Authentication:
  - `POST /v1/session` with `{"key":"<administrator-key>"}`.
  - Session cookie `firewalla_session` stored per router.
  - `X-Firewalla: 1` and JSON content type on POST requests.
  - `/v1/session/keepalive`, `/v1/session/logout`.
  - Handle 401 by prompting for the administrator key again.
- Source of truth:
  - `/dashboard/json/stats.json`
  - feature endpoints under `/v1/...` described below.
- No Encipher, Firewalla Cloud, LuCI RPC, UCI, ubus or SSH dependency.

### App architecture

```text
lib/
  app/
    app.dart                  # Material shell, theme, navigation
    router_session.dart       # selected Firewalla router/session
  design/
    ...                       # reused Openwalla dark design system/tokens
  models/
    firewalla_router.dart     # id, name, address, admin key, TLS setting, cache
    firewalla_snapshot.dart   # typed snapshot/interfaces/devices/links/policies
    device.dart / alert.dart / quality.dart / flow.dart / rule.dart ...
  services/
    firewalla_client.dart     # HTTP, cookie jar, headers, errors, timeouts
    firewalla_api.dart        # endpoint groups (auth, devices, quality, ...)
    secure_store.dart         # admin keys + router profiles
    snapshot_cache.dart       # per-router offline/stale cache
  state/
    ... Riverpod providers notifiers
  screens/
    login/
    dashboard/
    notifications/
    devices/
    device_details/
    network_performance/
    flows/
    rules/
    groups/
    quotas/
    qos/
    adblock/
    family/
    dns/
    vpn/
    network/
    system/
    settings/
  widgets/
    reused cards, gauges, charts, dialogs, status badges, navigation bars
```

### What to keep from the current APK

- Flutter project setup, Android/iOS build config, signing/release scripts.
- Color palette, typography, rounded card design, navigation bar/tab shell,
  dialogs, form controls, secure storage patterns.
- Reviewer/mock mode idea (rebuilt around Firewalla mock data).
- Multi-router picker and profile management UX.
- Dashboard card/gauge/chart widgets where they fit Firewalla data.
- Existing app tests as design references only; replace OpenWrt API tests.

### What to remove

- `lib/services/api_service.dart` LuCI RPC implementation and LuCI login.
- `lib/services/auth_service.dart` LuCI session logic.
- OpenWrt RPC ACL, router setup/install-job, SSH terminal/provisioning logic.
- OpenWrt-specific screens and helpers that do not exist in Firewalla
  standalone, including:
  - Wi-Fi radio/SSID/repeater management
  - OpenWrt package manager and router component deployment
  - Router password/router setup wizard/SSH terminal (unless later replaced by
    Firewalla administrator/session management)
  - LuCI interface/UCI mutation screens
  - Tor/Tailscale/OpenVPN/OpenWrt helpers that are not backed by Firewalla
    endpoints
  - OpenWrt-specific `openwrt-setup/` scripts and RPC ACL assets
- OpenWrt-only tests and mocks.
- Any cloud/remote tunnel logic not supported by Firewalla local API.

Keep the original upstream Openwalla project intact; do not remove OpenWrt
support from the upstream project.

---

## Phased roadmap

### Phase 0 — Baseline and inventory

- [x] Stay on the existing branch `deekseekv4.1-Flash-1214` (do not create a
      separate branch). Add the `openwalla-APK/` folder to git and commit the
      baseline before large deletions.
- [x] Record baseline: `flutter pub get`, `flutter analyze`, `flutter test`
      passed on the original OpenWrt app. (`flutter build apk --debug` remains
      environment-dependent because Android cmdline-tools/licenses are missing
      on this machine.)
- [x] Inventory every screen and service:
  - Keep the Openwalla design system, self-contained visual widgets, theme and
    reusable shell concepts; delete OpenWrt screens/services/tests and replace
    them with the Firewalla-only implementation.
- [ ] Decide whether to keep the existing Android application ID for update
      continuity or use a separate Firewalla app ID.
- [x] Record the Firewalla API snapshot schema and endpoint fixtures from the
      `firewalla` repository (`api/local-server.js`).

### Phase 1 — Strip OpenWrt and build the clean shell

- [x] Replace `Router` model with Firewalla router profile:
  - `id`, `name`, `address`, `adminKey`, `useHttps`, last known hostname.
- [x] Replace LuCI login with Firewalla administrator-key login:
  - Address input and admin key input.
  - HTTP with HTTPS fallback and self-signed certificate prompt flow.
  - Clear auth/API/timeout/unreachable errors.
- [x] Implement `FirewallaClient`:
  - Manual `firewalla_session` cookie handling.
  - `X-Firewalla: 1` header on POST.
  - JSON encoding/decoding, timeouts, 401 session-expiry exception.
  - Keepalive, logout and router switch/session cleanup.
  - Fixture tests against a local Dart `HttpServer`.
- [x] Remove LuCI/UCI/ubus/SSH service code, OpenWrt setup assets, old
      OpenWrt screens/tests and `openwalla-server` from this app.
- [x] Simplify main shell:
  - Dashboard, Devices, Notifications, Network Performance and More tabs.
  - Shared dark Openwalla theme, cards, gauges and responsive layout.
- [x] Add per-router secure storage (`firewalla_routers`,
      `firewalla_selected_router_id`) and ignore old OpenWrt profile keys.
- [x] Verification: `flutter analyze` has no issues; `flutter test` has 4
      passing Firewalla foundation tests.

### Phase 2 — Core data layer and mock fixture

- [ ] Implement `FirewallaApi` endpoint groups with typed models:
  - Snapshot, resources, status, devices, alerts, quality, flows, reports,
    rules/groups/quotas/qos, adblock, VPN, network and system.
- [ ] Add `AppState`/Riverpod providers for:
  - selected router, session, snapshot polling (15 s), pull-to-refresh,
    loading/error/offline states.
- [ ] Add Firewalla mock backend for reviewer mode and widget tests:
  - Sample devices (online/blocked/quarantined/offline), notifications,
    quality samples, flows, rules, VPN profiles.
- [ ] Add secure/stale snapshot cache per router for fast startup and offline
      display.

### Phase 3 — Dashboard and Notifications

- [ ] Dashboard:
  - Devices, Notifications, Rules summary cards.
  - Network Performance timeline with current latency and hourly average
    tooltips/labels.
  - System Resources gauges (CPU, memory, load) from `/v1/system/resources`.
  - Live traffic chart from `/v1/bandwidth/:name`.
  - Network links summary from snapshot/status.
- [ ] Notifications screen (`/v1/alerts`):
  - Search events.
  - Openwalla/Android-style colored notification cards.
  - Dismiss/archive individual cards, mark all as read.
  - Show/hide archived notifications.
  - Filter by New device / Latency / Internet connection.
  - Unread count in navigation/banner.

### Phase 4 — Devices and Device Details

- [ ] Devices page:
  - Online / Blocked / Offline clickable filters and counts.
  - Search by hostname/IP/MAC, sort by hostname/IP/status/usage.
  - Status dots and blocked/quarantined card styling.
- [ ] Device Details:
  - Download/upload totals.
  - Flows card with device flow count and navigation to `/v1/flows/:mac/:page`.
  - IP/MAC copy actions, interface, vendor, type, last seen, groups, schedule,
    identity/fingerprint evidence.
  - Rename via pencil.
  - Actions:
    - Approve / Revoke & quarantine.
    - Block/Unblock internet (`/v1/host/:mac/internet`).
    - Quarantine/Release (`/v1/host/:mac/quarantine`).
    - Edit schedule (`/v1/host/:mac/schedule`).
    - Ad Block shortcut (`/v1/adblock`).
    - VPN chooser shortcut (WireGuard/OpenVPN from `/v1/wgClient`,
      `/v1/openvpn`).
  - Busy states and confirmation dialogs.
- [ ] Flows:
  - Device/self target selector, live/history summary, paginated table,
    traffic totals.

### Phase 5 — Network Performance, speed and monitoring

- [ ] Network Performance page:
  - Network Timeline card with 12-hour hourly averages and hover/tap info.
  - Recent Events card with latest event and event list.
  - Ping Test card with Last 5 average, Min/Avg/Max and recent colored bars.
  - Monitoring Settings modal/screen: source interface, ping/DNS target,
    interval, Test now, Enable/Save, Pause.
- [ ] Speed tests (`/v1/speed`) and LAN speed tests (`/v1/lan-test`).
- [ ] Traffic and application usage reports (`/v1/traffic/*`,
      `/v1/app-usage/*`).
- [ ] Storage (`/v1/storage`), diagnostics (`/v1/system/diagnostics`), updates
      (`/v1/system/updates`), reboot (`/v1/system/reboot`), administrators
      (`/v1/administrators`), security events (`/v1/security-events`).

### Phase 6 — Rules, groups, quotas and QoS

- [ ] Rules:
  - `/v1/policy/rules`, `/v1/policy/preview`.
  - Device/group/app/category/country/region/domain/IPv4/port rules.
- [ ] Groups and schedules (`/v1/policy/groups`):
  - Members, pause, access hours, bedtime.
- [ ] Data quotas (`/v1/policy/quotas`).
- [ ] Smart Queue (`/v1/policy/qos`).
- [ ] Intrusion Detection (`/v1/policy/intrusion`), Active Protect
      (`/v1/policy/protect`) and diagnostics (`/v1/policy/diagnose`).

### Phase 7 — DNS, Ad Block, Family and security

- [ ] Ad Block (`/v1/adblock`):
  - Status, mode, lists/subscriptions, domain decisions, reports.
  - Per-device enable/exclusions.
- [ ] Family protection and SafeSearch (`/v1/adblock`).
- [ ] DoH (`/v1/adblock`).
- [ ] DNS logs and retention (`/v1/adblock`).
- [ ] Local DNS (`/v1/local-dns`).
- [ ] Geo-blocking only if supported by the current Firewalla API; otherwise
      leave it out until a backend endpoint exists.

### Phase 8 — VPN

- [ ] WireGuard server (`/v1/wgServer`), client (`/v1/wgClient`), site-to-site
      (`/v1/wgSite`).
- [ ] OpenVPN server/client (`/v1/openvpn`).
- [ ] Per-device/group VPN routing (`/v1/policy/vpn-routes`).
- [ ] VPN kill switch state.
- [ ] Device VPN chooser matching the web UI:
  - Off.
  - Configured WireGuard profile.
  - Configured OpenVPN profile.
  - Others... -> WireGuard/OpenVPN settings.
  - Selecting one disconnects the other; Off disconnects both.

### Phase 9 — Network configuration

- [ ] Interfaces/address/link state from snapshot + `/v1/system/status`.
- [ ] VLANs (`/v1/vlans`).
- [ ] NAT/port forwarding (`/v1/nat`).
- [ ] IPv6 (`/v1/ipv6`).
- [ ] Addressing — DHCP reservations and static routes (`/v1/addressing`).
- [ ] WAN failover (`/v1/standby`) and policy-based routing
      (`/v1/policy/routes`).
- [ ] WAN dashboard access (`/v1/wan-web`).

### Phase 10 — UX polish, offline and tests

- [ ] Match Openwalla/Android design consistently across all ported screens.
- [ ] Session expiry, router offline, stale snapshot and reconnect UX.
- [ ] Multi-router switching with isolated caches and cookies.
- [ ] Clear empty/error states for unsupported or unavailable features.
- [ ] Widget/unit/integration tests:
  - Login/session/401.
  - Dashboard and notifications.
  - Devices/actions/VPN chooser.
  - Network Performance settings.
  - Rules/groups/quotas/QoS.
  - Firewalla mock fixture.
- [ ] Remove/replace obsolete OpenWrt tests; keep design regression coverage.

### Phase 11 — Build and release

- [ ] `flutter analyze`
- [ ] `flutter test`
- [ ] `flutter build apk --debug`
- [ ] Validate against a real Ubuntu Firewalla standalone router on LAN.
- [ ] Sign and build release APK/AAB per `RELEASING.md`.
- [ ] Update README, screenshots, privacy/security notes and release notes.
- [ ] Publish release builds/source archive as appropriate and keep the
      OpenWrt app separate.

---

## Endpoint map

| Area | Firewalla endpoints |
|---|---|
| Auth/session | `POST /v1/session`, `POST /v1/session/keepalive`, `POST /v1/session/logout` |
| Snapshot | `GET /dashboard/json/stats.json` |
| System | `/v1/system/resources`, `/v1/system/status`, `/v1/system/diagnostics`, `/v1/system/updates`, `/v1/system/reboot`, `/v1/administrators`, `/v1/storage`, `/v1/security-events` |
| Notifications | `GET/POST /v1/alerts` |
| Devices | snapshot devices, `/v1/host/all`, `/v1/host/:mac/{name,schedule,internet,quarantine,approve,revoke}`, `/v1/policy/new-devices` |
| Flows | `GET /v1/flows/:target/:page` |
| Reporting | `/v1/bandwidth/:name`, `/v1/traffic/:hours/:kind/:name`, `/v1/app-usage/:hours/:device` |
| Performance | `GET/POST /v1/quality`, `POST /v1/quality/run`, `GET/POST /v1/speed`, `GET/POST /v1/lan-test` |
| Rules/groups | `/v1/policy/rules`, `/v1/policy/preview`, `/v1/policy/groups` |
| Quotas/QoS | `/v1/policy/quotas`, `/v1/policy/qos` |
| Security | `/v1/policy/intrusion`, `/v1/policy/protect`, `/v1/policy/diagnose` |
| DNS/Ad Block/Family/DoH | `/v1/adblock`, `/v1/local-dns` |
| VPN | `/v1/wgServer`, `/v1/wgClient`, `/v1/wgSite`, `/v1/openvpn`, `/v1/policy/vpn-routes` |
| Network | `/v1/vlans`, `/v1/nat`, `/v1/ipv6`, `/v1/addressing`, `/v1/standby`, `/v1/policy/routes`, `/v1/wan-web` |

---

## How we will execute it

1. **Use git on the existing branch** — stay on
   `deekseekv4.1-Flash-1214`, add `openwalla-APK/` to git and commit a baseline
   before deleting OpenWrt code.
2. **Cut the backend cleanly** — replace `api_service.dart`,
   `auth_service.dart`, `Router` and `app_state.dart` LuCI assumptions with
   `FirewallaClient`/`FirewallaApi` and Firewalla models. Prefer deleting dead
   OpenWrt code over leaving disabled branches.
3. **Keep the visual layer** — copy the design system, widgets and useful
   screen layouts; rebuild data wiring around the snapshot/providers.
4. **Ship one slice early** — login + dashboard + notifications + devices +
   device details + network performance, against the Firewalla mock fixture and
   a real router.
5. **Add feature groups in order** — rules/groups/quotas/QoS → DNS/Ad
   Block/Family → VPN → network configuration → system/admin.
6. **Test as we go** — mock fixture unit/widget tests, OpenWrt regression not
   needed for the new app, real-router smoke checks, then release build.

### Immediate first tasks

- [ ] On the existing `deekseekv4.1-Flash-1214` branch, add and commit the
      initial `openwalla-APK/` baseline (it is currently untracked).
- [ ] Run baseline Flutter checks.
- [ ] Write a short keep/delete screen inventory.
- [ ] Implement Firewalla router model + administrator-key login + session
      client.
- [ ] Build the Firewalla dashboard data provider and mock fixture.
- [ ] Port the Dashboard and Notifications screens first.

## Open decisions

- Whether to keep the same Android application ID (update path for existing
  users) or publish a separate Firewalla app ID.
- Final app name and branding for the Firewalla-only variant.
- Whether to preserve any OpenWrt features in the new app at all (recommended:
  no; use the original Openwalla app for OpenWrt).
- Minimum Firewalla router version/snapshot schema to support.
