# Fix — Firewalla live traffic counters and interface traffic

**Branch:** `deekseekv4.1-Flash-1214`

## Findings

The local web UI has an **Interface traffic** dashboard panel backed by:

- `GET /v1/bandwidth/:name` → `{now, samples: [{at, rx, tx}]}`
  - `rx`/`tx` are interface receive/send rates in bytes/sec
  - samples are recorded by the server's 15s snapshot collection
  - the web UI converts to Mbps (`n * 8 / 1e6`) and treats the latest sample as
    live when `now - at <= 45s`
  - range selector: 5 minutes / 1 hour / 24 hours
- `GET /v1/traffic/:hours/:kind/:name` → historical chart points
- snapshot `links` carry cumulative `rxBytes`/`txBytes` counters, which the app
  already uses to derive dashboard live RX/TX rates.

The Flutter `Live Throughput` screen was still calling the OpenWrt
`openwalla-device-traffic-summary` helper, so it failed on Firewalla.

## Fix

- `fetchLiveDeviceTrafficCounters` now returns snapshot client totals
  (`totalDownloadBytes` / `totalUploadBytes`) on Firewalla so the existing
  `LiveTrafficTracker` computes per-device live rates.
- Firewalla dashboard throughput setup now ignores a stale
  `primaryThroughputInterface` preference (for example an old OpenWrt
  `br-lan`) that does not exist in the Firewalla snapshot and would otherwise
  zero the Live Traffic card; it falls back to the combined WAN rate.

## Tests

Added a Firewalla AppState test verifying live device traffic counters from
snapshot totals; existing throughput/live traffic tests pass.

## Version

Bumped to `1.0.613+515` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
