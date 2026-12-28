# Phase 4C — Recent flows by device

## What changed

- The Zeek supervisor reads conn, conn_long, dns, http and ssl JSON logs every 15 seconds. It joins records by Zeek UID and replaces cumulative counters when a connection ends.
- The reader uses BroDetect's connection fields. Firewalla's FlowTool and the standalone reader now share `net2/flowEndpoints.js` for remote addresses, ports and sent/received payload bytes.
- The installer creates the `firewalla-flows` system group. FireApi reads a restricted snapshot under `/run/firewalla-zeek/`. Raw logs stay private to Zeek. The authenticated endpoint is `GET /v1/flows/self` or `GET /v1/flows/<MAC>`. No cloud enrichment or Encipher is used.
- **Recent flows** shows up to 100 connections ordered by last activity. Totals cover the displayed rows. Host information comes from observed DNS queries, HTTP Host or TLS SNI when available. The snapshot excludes HTTP paths.
- History starts when capture starts and resets on restart. The reader keeps up to 4,096 connections across devices for up to 24 hours. It reads at most the latest 2 MiB of new data per log per poll, so heavy traffic can leave gaps.

## VM check

Run the updated installer with `sudo bash install-firewalla-ubuntu.sh --zeek auto` on the single-NIC VM. This preserves the dashboard key and leaves routing off. The startup replay now verifies DNS-to-flow attribution.

1. On the VM run `curl -4IsS https://example.org/ >/dev/null`. Allow time for connection closure and dashboard refresh.
2. Open **Recent flows → This firewall**. Look for outbound TCP on port 443. For errors, check `sudo journalctl -u firewalla-zeek -u firewalla@api -n 40 --no-pager`.
3. Once a LAN is active, capture on its interface and use **Devices → Flows**. Client attribution requires the discovered IPv4 and MAC on that LAN. WAN capture alone cannot distinguish clients behind NAT. The installer refuses upgrades while the routing service is active or enabled.

Installer integrity and 30 automated tests passed on macOS, including sample Zeek logs and mobile Chrome. Live Ubuntu capture, systemd permissions and multi-device traffic remain to be verified.

## Follow-up — Ubuntu startup replay

The VM installed Zeek 8.0.11 and started the dashboard, then the offline test failed opening `dns.log`. Replaying the same packets with Zeek 9.0.2 on macOS reproduced the failure. Zeek renamed the file during rotation. The probe now disables rotation only for that replay. Live logs still rotate every 15 minutes.

The installer uses ustar to omit macOS extended attributes. Verified the rebuilt archive, all 30 standard tests and the additional real Zeek replay test. Rerun the updated installer with `--zeek auto` to validate startup on Ubuntu.
