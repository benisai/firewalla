# Fix — Firewalla Routing screen matches local web UI

**Branch:** `deekseekv4.1-Flash-1214`

## Problem

The APK Routing screen showed the OpenWrt PBR tab on Firewalla and static routes
were unsupported even though the local web UI manages both static routes
(`/v1/addressing`) and WAN preferences (`/v1/policy/routes`).

## Fix

### Routing screen (Firewalla)

- **No PBR tab** on Firewalla; OpenWrt keeps its existing Static/PBR tabs.
- Single Firewalla Routing list with:
  - **Static Routes** section: list cards, delete route, Add route sheet using
    online addressing links (`LAN (name)` labels), destination CIDR and next hop.
  - **Policy-based Routing** section: WAN preferences list (target name +
    Preferred WAN Primary/Backup), delete preference, Add preference sheet with
    device/group/VLAN target picker and Primary/Backup WAN picker.
  - Add preference is disabled with a note when no backup WAN/failover is
    configured (matches local web UI behavior).

### AppState Firewalla mapping

- `fetchStaticRoutes` reads `/v1/addressing` routes with linked interface
  labels and Active/Inactive status.
- `addStaticRoute` posts a revisioned `routes` edit with `{lan,dst,via}`.
- New `deleteStaticRoute` removes the route by index (also implemented for
  OpenWrt UCI).
- `fetchFirewallaAddressingLinks` returns online addressing links with labels.
- `fetchPbrPolicies` resolves device/group/VLAN labels and maps WAN preferences
  to `Preferred WAN` + Primary/Backup display.
- `fetchFirewallaWanPolicyTargets` returns available scope targets plus whether
  a backup WAN is configured.
- `addPbrPolicy` updates/appends rules through `/v1/policy/routes` with the
  current revision.

No Firewalla server scripts or processes were modified; all APIs used already
exist.

## Tests

- Extended Firewalla AppState tests for static route add/list/delete, WAN
  preference targets, add/update/delete and labels.
- Added `routes_screen_firewalla_test.dart` verifying the PBR tab is absent and
  both routing sections render on Firewalla.

## Version

Bumped to `1.0.618+520` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
