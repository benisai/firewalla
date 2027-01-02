# Fix — Always show the Dashboard Flows card on Firewalla

**Branch:** `deekseekv4.1-Flash-1214`

## Problem

The Dashboard hid the Flows card when the provider reported `none` (the
OpenWrt "Netify not installed" rule). Firewalla dashboard data was hardcoded to
`flowProvider: none`, so the card never appeared even though Firewalla always
provides flow history.

## Fix

- Dashboard screen:
  - Firewalla profiles always show the Flows card regardless of the OpenWrt
    `showFlowsCard` preference, flow mode, or provider value.
  - On Firewalla the card uses Detailed Flow / Firewalla labels and always opens
    `FlowsScreen` (never the OpenWrt installer/simple conntrack path).
  - OpenWrt visibility behavior is unchanged.
- Firewalla dashboard data now sets:
  - `flowProvider: OpenwallaFlowProvider.netify`
  - `flowSummary` with 24h flow count from `/v1/flows/self/0`
  - `netifyFlowCount` to the same count.

## Tests

- Extended Firewalla dashboard test to verify `flowProvider`, `flowSummary` and
  `netifyFlowCount` are populated.

## Version

Bumped to `1.0.614+516` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
