# Phase 6B — FireRouter integration

The original network manager and Ubuntu renderer share config validation. Ubuntu
validates a copy so generated UUIDs do not change the confirmed profile. It still
requires one physical WAN and one LAN. Multi-WAN, DHCP relay, aliases and DHCP
extra options are outside this profile.

The original plugin registry lookups and NetworkSetup queries now read Ubuntu
interface snapshots. FireRouter exposes read-only loopback GET endpoints under
`http://127.0.0.1:8837/v1/config/` for `interfaces`, `wans`, `lans` and `wan/links`.
Carrier readiness indicates a physical link. Internet reachability still uses
the existing optional Ubuntu worker. WAN samples include FireRouter's ping
threshold result and whether any replies arrived.

The two paths share DNS template rendering, IPv4 resolver filtering, DHCP
configuration and NAT rule generation. Ubuntu keeps its privileged network
helper and rollback journal. Appliance driver replacement, plugin reapply,
cloud configuration and Firewalla captive portal probes stay outside this path.

## Upgrade and verification

Run `sudo bash install-firewalla-ubuntu.sh --firerouter` on a managed installation.
The upgrade includes Phase 6A. It compares the rendered Netplan, DNS, DHCP and NAT
plan before installation. A mismatch stops the upgrade. The five application
services restart. The routing service and firewall keep running. Failed health
checks restore the previous application files.

Tests covered the original default and four-port validation fixtures, two-port
rendering, per-role lookups, unavailable carrier data, ping thresholds and
offline service startup. A simulation using the Phase 6A bundle and mocked
system services exercised plan mismatch, rollback and successful upgrade.
Live Ubuntu reboot and appliance integration remain unverified.
