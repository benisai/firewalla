# Phase 8A — Tagged LAN interfaces

The [VLANs page](../standalone/DASHBOARD.md#vlans) manages up to 32
802.1Q interfaces on the confirmed LAN parent. The existing untagged LAN,
WAN, DHCP, DNS, NAT and firewall rules stay unchanged. New links are
unnumbered with ARP and IPv6 address generation disabled. Per-VLAN IP
services and routed isolation are separate work for 8B and 8C.

## Implementation

- Extracted the link command from FireRouter's VLAN plugin and reused its
  interface validation and bounded integer helper. No appliance plugin loader,
  Encipher, cloud call or new npm package is needed.
- The authenticated local API delegates changes to the existing device socket
  and policy lock. Parent, revision, names and IDs are checked before changes.
  The UI displays carrier and byte counters. It never accepts shell commands.
- The helper checks the kernel alias, parent, protocol, ID and interface name
  before removal. It creates a replacement before retiring an old tag, verifies
  live link state, and reverses operations if applying or saving fails.
- Saved definitions live in root-only `/etc/firewalla/vlans.json`. Router startup
  restores them after checking the confirmed parent. Cleanup removes owned links.
  Errors are logged without blocking the main LAN. This file is separate from
  the configuration export. No VLAN is created by default.
- The `--vlans` upgrade checks device controls and kernel support, runs an
  isolated create/verify/delete test, updates the socket handler and dashboard,
  and restarts FireApi only. A failed readiness check restores previous files.

## Validation

Test coverage includes invalid and duplicate IDs, competing interfaces,
stale edits, saved-state failures, API authentication and mobile browser
create/edit/delete. The upgrade and rollback were simulated from Phase 7D.
Kernel namespace tests run on Ubuntu during installation. Physical tagging,
AP support, counter accuracy and reboot persistence remain unverified.
