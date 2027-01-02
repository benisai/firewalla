# Phase 9 — Network overview, VLANs, routing and WAN failover mapping

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Feed the reused Interfaces, VLANs, Routing and Multi-WAN screens from
Firewalla snapshot/network endpoints where equivalent data is available, and
prevent OpenWrt-only writes from hitting LuCI on Firewalla.

## What changed

### Interfaces/Network screen

- Firewalla dashboard `interfaceDump` rows now include:
  - `proto` (`static`/`wan`/layer type)
  - `up` state derived from snapshot `links`
  - `ipv4-address` with address + subnet prefix
  - `stats` RX/TX bytes from snapshot links
- `networkDevices` now carries the matching per-interface `stats` map so the
  existing interface cards show received/transmitted bytes.

### VLANs screen

- `fetchVlanTopology` maps `GET /v1/vlans` (`parent`, `items[].vid`, `name`,
  `enabled`, `interface`, `status`) into the existing `VlanTopology` model as
  read-only tagged VLAN entries, with conflict warnings.
- The existing VLANs screen layout is unchanged.

### Routing screen

- `hasPbrSupport` returns true on Firewalla.
- `fetchPbrPolicies` maps `/v1/policy/routes` `state.rules` (scope + primary/
  backup WAN preference) into existing `OpenwrtPbrPolicy` rows.
- `deletePbrPolicy` posts the revised rule list back to `/v1/policy/routes`.
- `addPbrPolicy` / `setPbrPolicyEnabled` report clear messages because
  Firewalla policy routing targets devices/groups/VLANs rather than domain PBR
  policies and has no enabled flag.
- `fetchStaticRoutes` returns empty on Firewalla and `addStaticRoute` reports
  unsupported instead of calling UCI.

### Multi-WAN screen

- `fetchMwan3Snapshot` maps `/v1/standby` (`primary`, `backup`, `health`) into
  the existing `Mwan3Snapshot` interface/policy cards; status is marked running
  when a backup is configured.
- `restartMwan3` is a no-op notification on Firewalla (failover is managed by
  Firewalla rather than mwan3).
- `getOpenwrtFeatureStatus` reports `mwan3` available on Firewalla so the
  reused screen opens instead of showing an OpenWrt install gate.

### API wrappers

- Added `FirewallaApi.vlans()`, `policyRoutes()`, `standby()`, `wanWeb()` and
  `setWanWebEnabled(bool)`.
- NAT/IPv6/Addressing endpoints have no existing screens in this APK and are
  left for future UI work.

## Tests

- Extended `test/firewalla_app_state_test.dart` fixture with `/v1/vlans`,
  `/v1/policy/routes`, `/v1/standby` and `/v1/wan-web`.
- Added tests for enriched interface rows/stats, VLAN topology mapping, static
  route/PBR behavior and standby → Multi-WAN snapshot mapping.

## Verification

```bash
cd openwalla-APK
flutter analyze
flutter test test/firewalla_app_state_test.dart \
  test/vlan_discovery_service_test.dart \
  test/mwan3_snapshot_test.dart \
  test/offline_router_state_test.dart
```

(If a named legacy test file is absent in the repo, the Firewalla AppState
suite and offline router state suite still cover the new mapping paths.)
