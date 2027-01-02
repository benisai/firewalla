# Fix — Firewalla CPU percentage displayed 100x too high

**Branch:** `deekseekv4.1-Flash-1214`

## Problem

The APK Dashboard CPU gauge did not match the local web UI although both read
`GET /v1/system/resources`.

## Cause

`SystemResourceMetrics._parseDirectCpu` applied OpenWrt fractional-value
heuristics to Firewalla's `cpuUsagePercent`:

```dart
if (parsed <= 1) return parsed * 100;
```

Firewalla already returns a 0–100 percentage, so 1% became 100%, 0.4% became
40%, etc. When Firewalla temporarily returned `cpuUsagePercent: null`, the APK
also fell back to a load-based estimate while the web UI shows no reading.

## Fix

- Read `cpuUsagePercent` explicitly and clamp it directly to 0–100 without
  fractional scaling.
- When `cpuUsagePercent` is present but null, return 0 instead of fabricating a
  load estimate (matches the web UI's empty gauge state closely; the rest of
  the OpenWrt CPU paths are unchanged).
- Load and memory math already matches the web UI.

## Tests

Added `SystemResourceMetrics` tests covering Firewalla CPU values 0.4, 1, 19,
100 and null, plus a `SystemResourcesScreen` widget test verifying the page
renders Firewalla CPU, memory, load and uptime values from the same parser.

## Version

Bumped to `1.0.616+518` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
