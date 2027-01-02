# Fix — Firewalla system resources on Dashboard and System Resources page

**Branch:** `deekseekv4.1-Flash-1214`

## Problem

The local web UI showed CPU, memory and load correctly from
`GET /v1/system/resources`, but the Flutter Dashboard gauge and System
Resources page showed memory as 0% and load values were wrong/zero.

## Cause

- Firewalla returns flat `memoryTotal` / `memoryFree`; the Flutter
  `SystemResourceMetrics` parser only read the nested `memory` map.
- `_parseDirectCpu` did not recognize Firewalla's `cpuUsagePercent` key.
- Firewalla returns raw load averages, while the dashboard assumed OpenWrt's
  65536 fixed-point values and used the 15-minute value instead of load[0].
- Uptime is not included in `/v1/system/resources`.

## Fix

- `SystemResourceMetrics.fromRouterData` now reads both OpenWrt nested memory
  and Firewalla flat memory fields, plus `cpuUsagePercent`.
- Firewalla dashboard mapping now stores raw load averages and an OpenWrt-
  compatible `memory` map in `sysInfo`; uptime is filled from
  `/v1/system/diagnostics`.
- Dashboard load gauge normalizes raw vs fixed-point load consistently and uses
  the 1-minute load (`load[0]`), matching the local web UI.

## Tests

- Added a Firewalla flat-fields test to `test/system_resource_metrics_test.dart`.
- Extended Firewalla AppState dashboard test to verify memory, CPU, raw load,
  uptime and the resulting metrics conversion.

## Version

Bumped to `1.0.612+514` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
