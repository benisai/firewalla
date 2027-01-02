# Phase 12 — Flows screen and flow block actions

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Port the reused Flows screen and Device Details Flows card onto Firewalla
`/v1/flows/:target/:page`, including protocol/search/time filters, pagination,
device names and flow block actions that create Firewalla custom rules.

## What changed

### Flows data layer

- `hasNetifySupport` and `isNetifyFlowEnabled` report support on Firewalla.
- `detectFlowProvider` returns `netify` for Firewalla flows.
- `fetchNetifyFlows` maps Firewalla flow rows into existing `NetifyFlow`
  objects:
  - `host`/`service`/`ip` → destination/application/destination IP
  - protocol numbers (6/17/1) → TCP/UDP/ICMP and port/device port
  - upload/download bytes → total bytes
  - device IP/MAC, direction and outbound interface
- Firewalla's 100-row history pages are read into Flows screen 250-row
  requests; filtered requests walk pages from the start and apply skip/offset
  over matching rows.
- All-device flows aggregate `self` plus snapshot device/offline-device
  targets, sort by timestamp and deduplicate.
- `fetchNetifyFlowCount` / `fetchOpenwallaFlowSummary` use the Firewalla flow
  page `summary.hourly` connection totals (falling back to returned rows).
- `fetchDeviceNameMaps` reads client MAC/IP → hostname maps from the live
  Firewalla snapshot so Flow cards show device names.

### Flow block actions

- `blockNetifyFlowDestinationIp`:
  - device scope resolves the source LAN IP to a snapshot MAC;
  - whole-network scope applies the rule to all current LAN devices.
- `blockNetifyFlowDomain` accepts an optional `sourceIp` from Flows screen,
  supports exact or root-domain targets, and resolves the source device.
- New Firewalla custom rules are posted one by one with revision tracking to
  `/v1/policy/rules`, then the snapshot/cache is refreshed.
- `lib/screens/flows_screen.dart` passes `widget.flow.deviceIp` as `sourceIp`
  when blocking a domain.

## Tests

- Extended `test/firewalla_app_state_test.dart` fixture with stateful
  `/v1/flows/:target/:page` handlers (105-row pagination page, TV and self
  flows, hourly connection summaries).
- Added tests for:
  - provider/support detection and summary counts
  - Firewalla flow → `NetifyFlow` field mapping
  - 100-row page pagination and filtered offset paging
  - all-device aggregation
  - MAC/IP name maps for Flows screen
  - device IP/domain block custom-rule creation and resulting rule list.

## Version

Bumped to `1.0.606+508` and rebuilt with:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
