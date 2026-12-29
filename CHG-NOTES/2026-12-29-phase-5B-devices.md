# Phase 5B · Dashboard device controls

Phase 5A reboot verified on the mini PC. Eight services returned active, forwarding
was enabled, the AP had a lease and the Pixel reached the internet over Wi-Fi.

- Added [device controls](../standalone/POLICIES.md#phase-5b) to the local dashboard.
  New blocks require a discovered LAN device. Offline entries remain removable.
- Reused Firewalla PolicyCore, isMacAddress, Iptables.Rule, the existing compiler
  and FireRouter's FIREWALLA_POLICY chain. Dashboard blocks precede manual rules.
- FireApi stays unprivileged. A group-restricted systemd socket accepts bounded
  requests for status or a single MAC and block flag. A file lock serializes
  changes with reloads. The helper tests the combined rules before applying.
- The --device-controls installer checks MAC matching in a temporary network
  namespace, probes the helper without root privileges and restarts FireApi.
  Routing, Zeek and hardening stay running. No Encipher or cloud calls.
- 61 local tests passed including Chrome, socket messaging, simulated reload
  and failed apply. Live Ubuntu enforcement and persistence remain unverified.
