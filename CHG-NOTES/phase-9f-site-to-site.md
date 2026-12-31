# Phase 9F — WireGuard site-to-site VPN

- Added a disabled-by-default link between two main IPv4 LANs. Each end authenticates one peer and routes one private prefix without NAT.
- Reused Firewalla’s WireGuard configuration renderer and handshake logic, FireRouter’s MTU and route arguments, the device policy lock, firewall transactions and nftables table ownership checks. No Encipher or cloud coordination.
- Added the authenticated /v1/wgSite endpoint and **Site-to-site** dashboard page. Only public settings cross the API. Revisions protect against stale edits. Private keys are separate from the server and client roles.
- Reserved the UDP listener against VPN servers and port forwards. Added forwarding protection for missing routes, startup restore and security checks for the key, peer, route, guard and forwarding rules.
- Updated interactive installation and the `--site-to-site` upgrade. The Ubuntu installer tests the link, handshake, route, firewall rules and cleanup in an isolated network namespace.

See [setup](../standalone/DASHBOARD.md#site-to-site-vpn) and [verification](../standalone/README.md#phase-9f--wireguard-site-to-site-vpn). Live two-router testing remains pending.
