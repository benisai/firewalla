# Phase 6V — Device and group data quotas

Run `sudo bash install-firewalla-ubuntu.sh --quotas` on the configured router.
Fresh installs include quotas. Sign back in and open **Quotas**. No caps are set
by default. Use Zeek on the LAN interface for per-device accounting.

## Behavior

- Combine uploads and downloads for each device or the current members of a
  group. Membership changes include or remove each member's whole period usage.
  A device can be subject to multiple independent caps.
- Reset daily, on Monday, or on the first of each month at router midnight.
  The dashboard shows the next reset and warns when LAN capture is unavailable.
- Local alerts record the observed 80%, 90% and 100% levels. A large transfer
  can jump over intermediate levels. At 100% the firewall pauses internet
  access. Removing a quota or resetting a period leaves other blocks in force.
- Backups include limits. Usage stays on the destination router. Older backups
  without quotas restore an empty quota list.

## Accounting and enforcement

The original DataUsageSensor and the local collector share data plan calculations.
FireApi reuses the Zeek byte deltas and Firewalla traffic aggregation functions.
It records per-MAC daily totals in the flow SQLite database for 33 days, with
no additional flow bodies. Limits and current pause expirations persist in
`/etc/firewalla/quotas.json`. The policy helper and schedule timer handle blocking
and expiry. No cloud account or Encipher service is involved.

Only observed public IPv4 connections attributed to LAN devices count. Capture
starts with this version. LAN-only transfers, router-generated tests and earlier
history are excluded. Delayed flow records, packet loss, disconnected monitoring
and changing MACs can affect totals. Transfers can exceed the cap before Zeek
publishes counters and FireApi reconciles. These are estimates for household use.

## Verification

Packaged tests cover repeated records, restart persistence, local calendar resets,
group pooling, threshold alerts, access control and mobile editing. A simulated
6U upgrade verified both scheduler copies. Live Ubuntu testing remains pending.

1. Keep management access on a separate device. On the test phone, disable
   cellular data and confirm **Quotas** shows LAN monitoring.
2. Add a daily 10 MB quota for the phone and download a larger file from the
   internet. Existing usage may trigger the pause immediately.
3. Check **Alerts**, **Devices** and `sudo iptables -nvL FIREWALLA_POLICY`.
   Verify a new connection fails on the phone and succeeds on another client.
4. Remove the limit and confirm access returns. Repeat with a two-device group
   and verify shared usage, then check reboot persistence and the next reset.
