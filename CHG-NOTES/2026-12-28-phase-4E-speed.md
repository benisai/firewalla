# Phase 4E — Internet speed tests

Use **Internet speed → Run speed test** to measure the VM's default Internet route. Tests start only on request. Each one transfers about 48 MB of synthetic data and may briefly affect other traffic. The test provider sees the connection's public IP. No dashboard credentials or flow records are uploaded.

## Implementation

- The original InternetSpeedtestPlugin and the standalone service share result conversion, Redis history parsing and the 48 manual tests per rolling day limit. The appliance's runtime speed-test binary is absent from the clone.
- The new worker uses Node 24 and [Cloudflare's HTTPS test endpoints](https://github.com/cloudflare/speedtest). It takes the median of three warm HTTPS requests and times four parallel downloads totaling 32 MB, then four parallel uploads totaling 16 MB. Results reflect this route and workload. Fast links may need larger transfers to reach full speed.
- The installer enables `firewalla@speed`, checks its Redis heartbeat and handles rollback. Only this worker's systemd override lifts the template's outbound IP restriction for DNS and HTTPS. The application fixes the hostname and rejects redirects. The authenticated API accepts no custom destinations.
- One test runs at a time, with a 90-second timeout. Results stay in local Redis for up to 30 days. The dashboard lists the latest 30 attempts. An unsuccessful run keeps the previous successful reading visible.

## Verification

The rebuilt installer passed integrity checks and 40 automated tests including worker startup, authentication, duplicate requests, daily limits, simulated transfer calculations and the mobile dashboard. Small live requests to both endpoints succeeded. A full Ubuntu run remains to be verified. For service errors use `sudo journalctl -u firewalla@speed -n 30 --no-pager`.
