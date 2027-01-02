# Openwalla APK Update Roadmap — Reuse UI, Replace Backend

## Decision

Keep the existing Openwalla Flutter **screens and UI**. The current app already
has the desired interface, visual language, navigation, dialogs and widgets.
Only the OpenWrt/LuCI code underneath should be replaced with the Firewalla
standalone local API.

This means:

- **Reuse all existing screens, layouts, widgets, themes and visual components
  under `lib/screens`, `lib/widgets`, `lib/design` and `lib/modules`.**
- Replace the OpenWrt data layer under the screens:
  - LuCI RPC, UCI, ubus, SSH provisioning and OpenWrt helper setup
  - OpenWrt-shaped models and `AppState` logic
  - OpenWrt-only management flows that have no Firewalla equivalent
- Keep the same screen routes and visual behavior wherever possible.
- Adapt data mapping inside screens/state only where Firewalla fields differ.
- Remove OpenWrt-only screens/actions only at the end, after the shared screens
  have been ported to Firewalla data.
- Treat `openwalla-APK/` as part of the `firewalla` git repository on the
  existing branch **`deekseekv4.1-Flash-1214`**. Commit and push after each
  phase.

> Status note: the first Phase 1 attempt deleted the old screens to create a
> clean app shell. That was reverted because it discarded the good UI. The UI
> is restored from baseline commit `91c2ef5b9`; implementation restarts from
> this screen-reuse plan.

### Why reuse the screens

- The existing UI is the product design: dark navy theme, rounded cards,
  charts, status colors, navigation, dialogs, toasts and animations.
- Rewriting screens would lose visual consistency and duplicate work.
- The real incompatibility is the backend: screens currently call LuCI-shaped
  `AppState`/`IApiService` methods. Replace that data layer while keeping the
  widget tree.
- Firewalla standalone already exposes local APIs for the same domains; the
  Flutter app becomes a native client for those endpoints.

---

## Target architecture

```text
lib/
  design/                 # keep existing design system/tokens
  widgets/                # keep existing reusable UI widgets (remove only
                          # widgets coupled to OpenWrt-only behavior later)
  screens/                # keep existing screens; change data wiring/source
  models/                 # keep screen-facing models; add Firewalla DTOs /
                          # converters
  services/
    api_service.dart      # eventually replaced by Firewalla client / adapter
    auth_service.dart     # Firewalla admin-key session instead of LuCI
    firewalla_client.dart # new: cookie/session HTTP client
    firewalla_api.dart    # new: endpoint groups and typed responses
    router_service.dart   # keep multi-router UI; Firewalla router profiles
  state/
    app_state.dart        # keep public screen-facing API; port internals from
                          # OpenWrt/LuCI to Firewalla domain by domain
```

### Backend

The app connects only to the Firewalla standalone local API:

- Base URL: `http://<router-lan-ip>` or `https://<router-lan-ip>:<port>`
  - Support self-signed certificates consistently with the existing app.
- Authentication:
  - `POST /v1/session` with `{"key":"<administrator-key>"}`.
  - Session cookie `firewalla_session` stored per router.
  - `X-Firewalla: 1` and `Content-Type: application/json` on POST.
  - `/v1/session/keepalive` and `/v1/session/logout`.
  - 401 -> return to login/key prompt.
- Snapshot/source of truth:
  - `/dashboard/json/stats.json`
  - feature endpoints under `/v1/...`
- No Encipher, Firewalla Cloud, LuCI RPC, UCI, ubus or SSH dependency.

### Screen reuse strategy

The existing screens depend heavily on `AppState` (`lib/state/app_state.dart`)
and `IApiService`/`RealApiService`. Do not rewrite screens first. Instead:

1. Add `FirewallaClient`, `FirewallaApi`, Firewalla router model/session and
   converters as new files alongside the existing interfaces.
2. Keep all screen files intact initially and keep the app compiling.
3. Move `AppState` domains one at a time from LuCI/UCI calls to Firewalla API
   calls, preserving the getters, notifier fields and action methods the
   screens already consume.
4. Where Firewalla data differs, translate into screen-facing models or adjust
   only that screen's binding/widgets while keeping its layout and visuals.
5. Use feature availability / router type to hide or replace only screens with
   no Firewalla equivalent at the end (for example OpenWrt Wi-Fi radio setup,
   OpenWrt package manager, OpenWrt router setup/deployment).
6. Keep `flutter analyze` and relevant screen/widget tests green after each
   domain.

---

## Phased roadmap

### Phase 0 — Baseline and inventory

- [x] Work on existing branch `deekseekv4.1-Flash-1214`; add and commit
      `openwalla-APK/` baseline with roadmap.
- [x] Baseline checks: `flutter pub get`, `flutter analyze`, `flutter test`
      passed on the original app. (`flutter build apk --debug` remains
      environment-dependent; Android cmdline-tools/licenses missing locally.)
- [ ] Inventory each screen/service as **reuse as-is / reuse with Firewalla
      binding / Firewalla replacement / OpenWrt-only remove later**.
- [ ] Record Firewalla API endpoint/response fixtures from
      `api/local-server.js`.
- [ ] Decide whether to keep the existing Android application ID or use a
      separate Firewalla app ID.

### Phase 1 — Add Firewalla foundation without deleting UI

- [x] Keep all current `lib/screens`, `lib/widgets`, `lib/design` and
      `lib/modules` files in place.
- [x] Add Firewalla backend fields/model alongside current `Router` storage:
  - `Router.backendType` (`openwrt` / `firewalla`) and `Router.adminKey`
    in JSON/storage/import-export with default `openwrt` compatibility.
  - Standalone Firewalla router model in `lib/models/firewalla_router.dart`.
- [x] Add `FirewallaClient`:
  - `POST /v1/session` with administrator key.
  - `firewalla_session` cookie handling.
  - `X-Firewalla: 1` header on POST.
  - HTTP/HTTPS fallback, self-signed certificate acceptance flow.
  - Keepalive, logout, 401 session expiry, friendly errors.
- [x] Add initial `FirewallaApi` methods for snapshot, resources, status,
      quality and alerts.
- [x] Add screen-facing DTO/converters for Firewalla snapshot and feature data.
- [x] Adapt existing login/router management UI to support Firewalla
      administrator-key authentication while keeping the current visual
      layout and navigation.
- [x] Wire Firewalla authentication into `AppState` without disrupting the
      existing OpenWrt login path.
- [x] Add a Firewalla mock backend/fixture for reviewer mode and tests.
- [x] Tests: Firewalla client auth/cookie/header tests and router/model tests
      pass; `flutter analyze` clean.

### Phase 2 — Core Firewalla models, mock fixture and `AppState` bridge

- [x] Typed Firewalla models:
  - `FirewallaSnapshot`, `FirewallaDevice`, `FirewallaInterface`,
    `FirewallaLink`; `toClient()` conversion to existing `Client`.
  - `FirewallaQuality`, `FirewallaQualitySample`, `FirewallaQualityConfig`.
  - `FirewallaApi.snapshot()` and `FirewallaApi.qualityData()`.
- [x] Local Firewalla mock fixture (`lib/services/firewalla_mock.dart`) with
      sample devices, blocked/quarantined state, resources, quality samples
      and notifications.
- [x] Replace OpenWrt snapshot loading in `AppState` with Firewalla
      `/dashboard/json/stats.json` polling while keeping screen-visible
      state/notifier behavior.
- [x] Add `/v1/system/resources`, `/v1/system/status`, `/v1/quality`,
      `/v1/alerts`, `/v1/bandwidth/:name`, `/v1/traffic/*`, `/v1/app-usage/*`.
- [ ] Port loading/error/offline/stale snapshot behavior without changing
      screen layouts.
- [x] Keep pull-to-refresh and existing navigation/tab structure.

### Phase 3 — Dashboard and Notifications screens

- [x] Reuse existing Dashboard screen/widgets with Firewalla data:
  - [x] Devices, Notifications, Rules summary cards.
  - [x] Network Performance timeline and hover/focus/detail behavior.
  - [x] System Resources gauges.
  - [ ] Live traffic chart and link summary.
- [x] Reuse existing Notifications screen with `/v1/alerts`:
  - Search, colored notification cards, archive/read state.
  - Mark all as read.
  - Show/hide archived notifications.
  - Filters for New device / Latency / Internet connection if matching the
    current design.
- [x] Keep dashboard/notifications widget tests updated for Firewalla data.

### Phase 4 — Devices and Device Details

- [x] Reuse existing Devices screen with Firewalla snapshot devices:
  - [x] Online / Blocked / Offline counts and clickable filters.
  - [x] Search, sort, device cards, status styling.
- [x] Reuse/adapt Device Details screen:
  - [x] Download/upload, IP/MAC, vendor, type from snapshot/identity.
  - [x] Rename (`/v1/host/:mac/name`), block/unblock internet
        (`/v1/host/:mac/internet`), quarantine/release
        (`/v1/host/:mac/quarantine`), pause mapped to internet block.
  - [x] New-device quarantine enable/disable and device release via
        `/v1/policy/new-devices` + `/v1/host/:mac/quarantine`.
  - [x] Firewall state reads (`blockedMacs`, `quarantinedMacs`) for device
        cards, details and quarantine banner.
  - [ ] Flows card/count, groups, schedule, identity evidence, Ad Block and
        VPN chooser on Device Details.
- [x] API wrappers mapped to:
  - `/v1/host/all`, `/v1/host/:mac/{name,schedule,internet,quarantine,approve,revoke}`
  - `/v1/policy/new-devices`, `/v1/flows/:target/:page`, `/v1/adblock`
- [ ] Reuse existing Flows screen and pagination with `/v1/flows` (mapping
      Netify-style flow rows from the Firewalla history page).
- [ ] Static IP reservation / remove device record currently report a clear
      unsupported message on Firewalla; hide or replace those actions later.

### Phase 5 — Network Performance and monitoring screens

- [x] Reuse Network Performance screen/widgets:
  - [x] Network Timeline, Recent Events, Ping Test Min/Avg/Max and colored
        bars from `/v1/quality` and `/v1/alerts`.
  - [x] Monitoring settings UI: target saved via `/v1/quality`, threshold
        kept locally; speedtest schedule preferences stored locally.
  - [ ] Dedicated enable/pause and Test-now controls mapped to `/v1/quality/run`.
- [x] Reuse Speed Tests with `/v1/speed` (manual `POST {run:true}`, result
      parsing with server/sponsor label). LAN speed API wrappers added; no
      existing LAN speed screen in the app yet.
- [x] Reuse Storage/Diagnostics/System Logs screens with `/v1/storage`,
      `/v1/system/diagnostics`; `/v1/system/updates` and
      `/v1/security-events` wrappers added.
- [x] Map reboot/password settings to `/v1/system/reboot` and
      `/v1/administrators` (password change re-authenticates with the new
      administrator key).

### Phase 6 — Rules, groups, quotas and QoS screens

- [x] Reuse existing Rules UI with `/v1/policy/rules`:
  - [x] Custom Firewalla rules mapped to `OpenwrtFirewallRule` (scope,
        target, protocol/port, action, enabled).
  - [x] Toggle enabled / delete via `POST /v1/policy/rules`.
  - [ ] Rule creation/editing for app/category/country/domain/IPv4/port
        targets and `/v1/policy/preview` (no rule editor in current UI).
  - [x] Port forwards report a clear unsupported message on Firewalla.
- [x] Reuse groups/parental/scheduler UI with `/v1/policy/groups` and
      `/v1/host/:mac/schedule`:
  - [x] Parental profile list/create/update/delete/pause mapped to Firewalla
        groups (name, members, blocked/paused, single bedtime schedule window).
  - [x] Device schedules list/save/delete mapped to Firewalla host schedules;
        individual schedule pause/resume reports unsupported.
  - [ ] Per-profile content filter DNS/daily limits and activity history need
        `/v1/adblock` family controls; currently no-op/empty on Firewalla.
- [ ] Reuse Quotas UI with `/v1/policy/quotas` (no existing quota screen in
      this APK).
- [x] Reuse Smart Queue UI with `/v1/policy/qos` (enabled + download/upload
      Mbps, preserving Firewalla per-scope QoS rules).
- [ ] Reuse Intrusion/Active Protect UI with `/v1/policy/intrusion`,
      `/v1/policy/protect`, `/v1/policy/diagnose` (no existing screens in
      this APK).

### Phase 7 — DNS, Ad Block, Family and security screens

- [x] Reuse Ad Block screen/reports/exclusions with `/v1/adblock`:
  - [x] Settings: enabled (`default on/off`), Safe Search
        (`safeSearch` default), installed feature gate, status.
  - [x] Activity/report screen from `dnsLogs` + status stats converted into
        existing `AdblockReport` model (recent page, 24h buckets).
  - [x] Device exclusions map to per-device `device ... off/inherit` DNS
        policy actions.
  - [ ] OpenWrt named feed subscriptions are not mapped to Firewalla URL
        subscriptions; feed checkbox changes are currently no-ops.
- [x] Reuse SafeSearch toggle via Firewalla `safeSearch` family action; no
      dedicated Family/DoH screen exists in this APK yet.
- [x] Reuse DNS screen host entries with `/v1/localDns` (list/add/edit/delete
      maps to revisioned local DNS records).
- [ ] DNS Logs UI and DoH provider settings remain unavailable in the reused
      screens; `/v1/adblock` `dnsLogs`/`dohStatus`/`doh` wrappers are ready
      for a future screen.
- [ ] Geo-blocking screen remains `/v1/policy/rules` geography work.

### Phase 8 — VPN screens

- [x] Reuse existing VPN screen for WireGuard server/client with
      `/v1/wgServer` and `/v1/wgClient`:
  - [x] Server settings read/save, enable/disable (Firewalla requires a peer
        before enabling), public key display.
  - [x] Server client profiles list/create/delete mapped to Firewalla peers;
        app generates X25519 keypairs locally and stores client private keys /
        profile metadata in secure storage.
  - [x] Client settings read/save mapped to Firewalla public fields; private
        key field is kept locally for display, and saving while enabled
        disconnects, edits and reconnects through the API.
  - [ ] OpenVPN, site-to-site and `/v1/wgSite`/`/v1/openvpn` have no existing
        UI screen in this APK yet; API wrappers remain ready.
  - [ ] Importing a provider WireGuard client config cannot install its
        private key through the Firewalla API; provider configs need the
        Firewalla router public key instead.
- [ ] VPN routing/kill switch UI with `/v1/policy/vpn-routes` (no existing
      screen in this APK yet).
- [ ] Device Details VPN chooser (no existing UI in current Device Details).

### Phase 9 — Network configuration screens

- [x] Reuse Interfaces/Network screen with Firewalla snapshot:
  - [x] `interfaceDump` rows now include `proto`, up state from links,
        `ipv4-address`/prefix and per-interface RX/TX `stats`.
  - [x] `networkDevices` stats map feeds interface cards and throughput.
- [x] Reuse VLANs screen with `/v1/vlans` (read-only topology view: VID,
      name/parent, interface, enabled/local, conflict warnings).
- [x] Reuse Multi-WAN screen with `/v1/standby` (primary/backup interfaces and
      standby policy summary; restart is a no-op notification on Firewalla).
- [x] Reuse Routing screen partially with `/v1/policy/routes`:
  - [x] PBR tab lists Firewalla WAN preference rules and supports delete.
  - [ ] Add/toggle PBR policies are rejected with clear messages because
        Firewalla routes by device/group/VLAN rather than domain/interface;
        static routes are not exposed by the local API.
  - [x] Static tab safely shows empty; adding static routes reports unsupported.
- [x] Added `/v1/wan-web`, `/v1/vlans`, `/v1/standby` and
      `/v1/policy/routes` API wrappers.
- [ ] NAT (`/v1/nat`), IPv6 (`/v1/ipv6`) and Addressing (`/v1/addressing`)
      have no existing screens in this APK; API wrappers remain for future UI.
- [ ] Remove OpenWrt-only network screens/controls only where no Firewalla
      equivalent exists (deferred to Phase 10 final cleanup).

### Phase 10 — Remove OpenWrt-only code and finish offline/UX

> **Status: ON HOLD.** Keep the dual OpenWrt/Firewalla setup in the APK for
> now while additional real-router testing is done. Do not delete the
> OpenWrt/LuCI/UCI/SSH code, `openwrt-setup/` helpers, or OpenWrt-only screens
> until testing confirms the Firewalla paths and the user explicitly resumes
> this cleanup.

- [ ] Delete dead LuCI/UCI/ubus/SSH services, OpenWrt setup helpers,
      `openwrt-setup/`, OpenWrt-only tests and unused models after domains are
      ported. **Deferred:** shared screens still keep an OpenWrt fallback path
      and the existing OpenWrt test suite is intentionally kept green; deleting
      these now would break unported domains/screens. Revisit after the
      remaining OpenWrt-only screens are retired.
- [x] Hide OpenWrt feature-install prompts on Firewalla when a feature has no
      Firewalla equivalent (shows a clear "not available on this Firewalla
      router" card instead of offering SSH/package installation).
- [ ] Remove/hide remaining OpenWrt-only screens (Wi-Fi radio setup, package
      manager, OpenWrt router setup/component deployment, Tor/Tailscale, etc.)
      that are still reachable from navigation.
- [x] Keep Openwalla dark theme, screen layout, dialogs, animations, navigation
      and reusable widgets intact.
- [x] Offline/stale snapshot caching per router for Firewalla dashboard and
      devices; automatic fallback to cached snapshot on dashboard failure;
      session-expiry recovery via saved administrator key and retry banner;
      clear session/error states.
- [x] Widget/unit tests for Firewalla login screen, models, client and AppState
      bridge using local HTTP fixture + mock data; real-router smoke checks
      remain for Phase 11.

### Phase 11 — Build and release

- [x] `flutter analyze` — no issues found.
- [x] `flutter test` — all 679 tests passing (also fixed the pre-existing
      `/tmp/openwalla-dnsmasq.log` default in
      `openwrt-setup/files/openwalla-adblock-reports.sh` so the runtime-path
      test is green).
- [x] `flutter build apk --debug` — built with the repository helper script:
      `./scripts/build_apk_from_copy.sh debug --apk-test` (clean copy in
      `.openwalla-build/`, outputs in `dist/apk/`, test copy in `APK-TEST/`).
      `flutter doctor` still warns about missing cmdline-tools/licenses, but
      the helper's Gradle build succeeds on this machine.
- [ ] Validate on a real Firewalla standalone Ubuntu router on LAN.
- [ ] Sign/build release APK/AAB per `RELEASING.md`.
- [ ] Update screenshots and release notes in the release channel (this pass
      documents changes in `chg-notes/` and `roadmap.md`).
- [x] Commit and push each phase on `deekseekv4.1-Flash-1214`.

### Phase 12 — Flows screen and flow block actions

- [x] Reuse existing Flows screen with Firewalla `/v1/flows/:target/:page`:
  - [x] Map Firewalla flow JSON (`host`, `service`, `protocol`, `port`,
        `deviceIP`/`devicePort`, `ip`, `upload`/`download`, `direction`,
        `interface`) into existing `NetifyFlow` rows.
  - [x] Read real device MAC names/IP names from the snapshot for the reused
        hostname maps.
  - [x] Paginate Firewalla's 100-row pages into Flows screen 250-row batch
        requests, including filtered offset handling for protocol/search/time
        filters.
  - [x] All-device flow list aggregates `self` plus snapshot device targets,
        sorted by timestamp with deduplication.
  - [x] Dashboard flows card, Device Details Detailed Flow card and flow count
        summary now use Firewalla flow data.
  - [x] Flow block actions create Firewalla custom rules:
        - destination IP block per device or all LAN devices
        - domain block per device (root-domain extraction supported)
        - source device resolved by LAN IP from the live snapshot
- [ ] Remaining APK feature coverage (future phases): DNS Logs/DoH/Family
      screens, OpenVPN/site-to-site/VPN routing UI, quotas/intrusion UI where
      added, and remaining unported OpenWrt-only screen gating.

### Phase 13 — Services, DNS block list and firewall overview

- [x] Reuse existing Services screen with `/v1/system/diagnostics`:
  - [x] Map Firewalla service rows (`name`, `state`, `restarts`) into
        `OpenwallaServiceStatus` cards.
  - [x] Service enable/disable and start/stop/restart actions report a clear
        unsupported message (no Firewalla API for unit control).
- [x] Reuse DNS screen Blocked Domains panel with `/v1/adblock` manual block
      list:
  - [x] List blocked domains as `127.0.0.1` DNS entries.
  - [x] Add/edit/delete blocked domains through `add`/`remove` `block` actions.
- [x] Reuse Interfaces firewall overview with Firewalla snapshot interfaces:
  - [x] Map `lan`/`wan` interfaces into existing firewall zone cards.
  - [x] Firewall zone editing reports unsupported instead of calling UCI.
- [x] CPU/Memory process screens return a clean empty list on Firewalla rather
      than attempting SSH/LuCI process commands.

### Phase 14 — Usage statistics, monthly usage and app usage

- [x] Reuse Monthly Usage / Usage Settings / Statistics screens with
      Firewalla reporting:
  - [x] `fetchVnstatInterfaceNames` lists snapshot interfaces with WAN first.
  - [x] `fetchVnstatUsageSamples` reads `/v1/traffic/:hours/interface/:name`
        and maps chart points into existing `VnstatUsageSample` rows, with
        per-period time cutoff and offline snapshot cache.
  - [x] `fetchMonthlyUsageSettings` / `saveMonthlyUsageSettings` store the
        month start day, monitored interface, chart unit and monthly limit in
        the per-router snapshot cache on Firewalla.
  - [x] `hasStatisticsSupport` returns true for a connected Firewalla router.
  - [x] `fetchNlbwTopDevices` maps snapshot client download/upload totals.
  - [x] `fetchNlbwProtocolUsage` maps `/v1/app-usage/24/all` apps into the
        existing protocol/application usage cards.
- [ ] Remaining unused OpenWrt statistics helpers (vnstat/nlbw shell parsers)
      stay in place for the dual-backend setup.

### Phase 15 — Welcome flow, flow settings and flow usage

- [x] Skip the OpenWrt welcome-deployment flow on Firewalla profiles so login
      lands directly in the reused app screens.
- [x] Reuse Flows Settings dialog with a Firewalla-local preference store
      (enabled, poll seconds, retention hours, local collector mode).
- [x] Reuse Flow Usage sheet with snapshot client totals
      (`downloadedBytes`, `uploadedBytes`, per-device usage sorted by total).

### Phase 16 — Static IP reservations and advanced API wrappers

- [x] Reuse Device Details static IP reservation UI with Firewalla
      `/v1/addressing`:
  - [x] Add/update reservations (`reservations` kind, active LAN link from
        addressing `links`, MAC + IPv4; update removes old then adds new).
  - [x] Remove reservations when static IP is disabled.
  - [x] Overlay reservation IPs onto snapshot clients so Device Details and
        device cards display the saved static IP.
- [x] Remaining Firewalla API wrappers added for future screens:
      `addressing()`, `nat()`, `ipv6()`, `wgSite()`, `openvpn()`,
      `vpnRoutes()`.

### Phase 17 — Final verification of APK phases 12–16

- [x] `flutter analyze` — no issues found.
- [x] Full `flutter test` suite — all tests passing after phases 12–16.
- [x] Debug APK rebuilt with `./scripts/build_apk_from_copy.sh debug --apk-test`
      at version `1.0.611+513`; only the current test APK is kept in
      `APK-TEST/`.
- [x] Phase 10 cleanup remains ON HOLD; dual OpenWrt/Firewalla fallback is
      intentionally preserved.

---

## Firewalla endpoint map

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

No Firewalla backend changes are required for the first pass unless a screen
needs data not exposed; add endpoints only when necessary and keep everything
local/no-cloud.

---

## How we will execute it

1. **Stay on `deekseekv4.1-Flash-1214`** and commit/push each phase.
   Bump the `version:` in `openwalla-APK/pubspec.yaml` before every commit
   (version name + build number) and rebuild the test APK with
   `./scripts/build_apk_from_copy.sh debug --apk-test`.
2. **Keep all screens and UI files**; do not delete UI to simplify the port.
3. **Add Firewalla client/API/models first**, behind the existing screen state.
4. **Port `AppState`/services domain by domain**, preserving screen-facing
   getters/actions and widget layouts.
5. **Start with Dashboard + Notifications + Devices + Device Details +
   Network Performance**, using a Firewalla mock fixture and real router.
6. **Continue domains in phases** (rules/groups/quotas/QoS, DNS/adblock,
   VPN, network config, system/admin).
7. **Delete only dead OpenWrt-specific code and non-mappable screens at the
   end**, after all shared screens work on Firewalla.

### Immediate next tasks

- [ ] Confirm the screen reuse inventory (`lib/screens` files list).
- [ ] Add Firewalla router/session/client/API files without removing existing
      OpenWrt files.
- [ ] Wire Firewalla login option into existing login/manage-router UI while
      keeping the layout.
- [ ] Build snapshot/resources/alerts/quality mapping consumed by existing
      Dashboard/Notifications/Devices screens.
- [ ] Add Firewalla mock fixture and first widget tests.
