# Phase 5C · Manual quarantine and device access UI

- Reused Firewalla MAC validation and the standalone authenticated API, local policy socket, lock, startup and reload paths. Internet blocking retains the existing FireMain policy compiler.
- Added Block internet, Quarantine, Release and Unblock state handling, filter counts, mobile device cards and saved offline entries. Each restriction can be cleared independently.
- Added a dedicated nftables netdev table on the selected LAN interface. Quarantine drops traffic from a selected MAC and unicast traffic back to it. This includes gateway DNS and DHCP. Same-bridge traffic requires AP or switch isolation. No automatic quarantine of newly discovered clients.
- Both interactive setup and the --device-controls update check kernel support in a separate network namespace. The live update restarts FireApi and adds a network cleanup hook.
- 71 local tests passed. Ubuntu kernel enforcement, real restart and client recovery remain pending. See [testing instructions](../standalone/POLICIES.md).
