# Phase 10F — Network topology map

- Added a responsive Openwalla map with WAN links, LAN and routed VLAN branches, searchable clients, access badges and links to device details.
- Reused FireRouter interface roles and UUIDs, FireMain link counters and host observations, and FireApi's authenticated dashboard snapshot. Shared the existing device inventory, preferred labels, VLAN formatting and device links.
- Kept unknown and offline clients outside the connected tree. The view makes no assumptions about physical connections, Wi-Fi association or active WAN selection.
- Added `--topology` for existing installations and included the map in interactive setup. The upgrade checks the map panel and unauthenticated rejection of the snapshot URL. No new service, network scan, Encipher or cloud connection.
- Browser checks cover responsive layout, device links, escaped names, filtering, large branches, VLAN membership and logout. [Live router checks](../standalone/README.md#project-checklist-through-phase-10f) remain pending.
