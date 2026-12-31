# Phase 9E — VPN kill switch

Upgrade a confirmed router with `sudo bash install-firewalla-ubuntu.sh --vpn-kill-switch`. The interactive installer also includes the switch. Both test strict and ordinary rules in an isolated network namespace. Installation leaves the switch off unless already enabled.

This adapts Firewalla’s strictVPN behavior from extension/vpnclient/VPNClient.js. The existing FireRouter policy routes, VPN mark and device and group selection remain in use. An nftables forward hook checks the actual outgoing interface before established traffic can pass. The rule permits marked IPv4 traffic to continue through normal checks on a VPN client interface and drops other forwarded traffic from protected devices. It works independently of tunnel state. Unlike the appliance’s fallback route in a VPN table, this guard also covers missing routes and disabled clients. No Encipher or cloud service is involved.

The switch is stored as strictVPN in /etc/firewalla/vpn-routes.json. Phase 9D files default to off. A checked nftables transaction replaces the owned IPv4 classifier with a dual-stack table. A saved strict policy must verify before forwarding starts. If startup fails, use local console access to inspect the network journal and nftables errors.

- [x] Test upgrade compatibility, device exceptions, group order, both client interfaces, IPv6 blocking rules, rollback, startup failure and dashboard controls.
- [ ] On Ubuntu, compare a protected device with a Normal WAN device using both VPN clients. Verify established and new sessions during disconnect, WAN failover, reboot and reconnect. Test IPv6 and split destinations. Run `--security` and verify disabling restores ordinary routing.

Open **VPN Routing → VPN kill switch**. To protect just one device, set **Normal WAN** as the default, save an **Active VPN** rule for the device, then turn on the switch. With **Active VPN** as the default, protection covers the whole main LAN except Normal WAN overrides.

Protection stays on after a reboot or manual disconnect. Without a tunnel, protected devices lose forwarded internet access. With a split tunnel, only destinations reached through the VPN are available. Forwarded IPv6, routed access to other LANs and replies through WAN port forwards are blocked for those devices.

Same-LAN traffic and local gateway services remain available. The router’s own DNS queries can still use WAN. VLAN clients and devices assigned to Normal WAN are outside the switch. As with other MAC-based policies, a randomized MAC can change which rule applies.

## Installer correction

Running wireguard.js directly started its namespace test before publishing the routing mark and client interface. That produced an undefined nftables mark even with both VPNs disabled. The CLI now publishes both values before dispatch, and routing rejects an invalid mark before submitting rules. A regression test runs the CLI with Linux commands stubbed and checks all four combinations of routing default and kill switch. The Ubuntu installer still tests the actual nftables rules in a private namespace.
