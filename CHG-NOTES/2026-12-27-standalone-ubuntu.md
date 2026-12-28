# December 27, 2026 — Standalone Firewalla on Ubuntu

## Phase 3

[8799cce1c](https://github.com/benisai/firewalla/commit/8799cce1c78f89f2b60e64ede3d2325a0763aa90) bundled FireRouter, FireMain, the authenticated local API and dashboard in one Ubuntu installer. The services run without Encipher or Firewalla cloud pairing. Observation mode leaves routing, DHCP, DNS and firewall enforcement disabled by default.

## Installer updates

- [b9582ca7c](https://github.com/benisai/firewalla/commit/b9582ca7c5a626ce86b544dadbd1a9b8efd502f5) renamed the bundled router directory to `firerouter/` and updated the installer paths.
- [bea386f2c](https://github.com/benisai/firewalla/commit/bea386f2c48e17f11f581b3889f4e96fb9f8acb5) standardized the Firewalla name across services, configuration, dashboard and installer.
- [2cb5b41ff](https://github.com/benisai/firewalla/commit/2cb5b41ff1d7a42062f53ebda18fae22826df875) added Ubuntu 26.04 LTS support and checked Redis package availability before installation.
- [b8a966d90](https://github.com/benisai/firewalla/commit/b8a966d90b551d46e6988d8387d5a809b73edb46) added Ubuntu 26.10 support and documented testing with one network interface.

On the single-NIC VM, all three observation services started and dashboard login worked. An unassigned interface and zero LAN devices were expected before LAN configuration.

Next came [Phase 4B — optional passive Zeek capture](2026-12-28-phase-4B-zeek.md).
