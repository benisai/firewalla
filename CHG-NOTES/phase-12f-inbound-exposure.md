# Phase 12F — Inbound exposure

Open **NAT → Inbound exposure**. Saved port forwards, remote-initiated flow
records and UPnP leases appear separately. A disabled forward can still have
historical observations. A lease alone says nothing about current reachability.

The authenticated `GET /v1/exposure` reuses the NAT list, FireRouter network
inventory and local Zeek history. It follows Firewalla’s BroDetect and
OpenPortByInboundFlowSensor endpoint grouping with the shared flowEndpoints
projection. The report excludes outbound traffic and local source ranges.
The latest 10,000 records within 24 hours supply at most 100 endpoint rows.

The passive reader follows UPNPSensor and FireRouter miniupnpd’s
`/run/upnp.<interface>.leases` convention. It skips expired and duplicate
entries, ignores descriptions, rejects symlinks and limits each file to
256 KiB and 128 mappings. Missing, partial and unavailable sources are labeled.
There is no UPnP discovery, new listener, port opening, Encipher or cloud call.

## Installation and verification

Included in clean installs. On an existing router run
`sudo bash install-firewalla-ubuntu.sh --exposure` and sign back in.

- [x] Standalone suite passed 357 tests with four optional skips. Tests cover
  authentication, stale capture, endpoint filtering and lease handling.
- [x] Chrome confirmed the panel loads and displays a disabled forward.
- [ ] Check actual Zeek translation, lease permissions and unchanged firewall
  rules during refresh on Ubuntu.

See the [dashboard guide](../standalone/DASHBOARD.md#inbound-exposure).
