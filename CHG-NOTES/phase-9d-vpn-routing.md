# Phase 9D — Per-device VPN routing

Run `sudo bash install-firewalla-ubuntu.sh --vpn-routing` on a confirmed router. The interactive installer also stages these controls. The upgrade keeps existing routes and does not enable a tunnel. Both install paths test the nftables rules in an isolated network namespace.

The authenticated /v1/policy/vpn-routes endpoint uses the existing device policy lock, revision checks, Firewalla group records and device-first member selection. The rules follow Monitorable.vpnClient semantics. True selects the active client, null clears its routing bit and deleting a rule restores inheritance. The nftables table firewalla_vpn_routes only clears the shared VPN mark on original main LAN traffic after client marking and before WAN preferences. Both clients retain their existing FireRouter policy lookups, NAT and firewall checks. Group changes update the classifier and referenced groups cannot be deleted. Settings persist in /etc/firewalla/vpn-routes.json outside the dashboard backup. The security audit compares the live rules with the installed policy.

- [x] Test both defaults, inheritance, group precedence, stale and unknown targets, rollback, API authentication and mobile controls.
- [ ] On Ubuntu, compare external IPv4 addresses on two LAN clients with one selected. Repeat with each VPN client, check split routes, blocks, WAN preferences and group membership changes. Reboot and run `--security` before disconnecting and checking normal WAN access.

Open **VPN Routing** or choose **VPN routing** beside a device. The default **Active VPN** preserves previous behavior. To tunnel only selected devices, set **Normal WAN** as the default, then save **Active VPN** rules for those devices or groups. For a single exception, keep the VPN default and give the device a Normal WAN rule.

Up to 64 rules are shared by WireGuard and OpenVPN. Only one outbound client can be active. Explicit device rules override groups, then the first matching group wins. Use **Move up** to change group order. Removing a rule restores inheritance. Rules follow MAC addresses, so a randomized MAC may need a new rule.

Only main LAN IPv4 traffic matching the active profile’s destination prefixes uses the tunnel. Static and connected routes, router DNS, VLANs and IPv6 keep their paths. Normal WAN respects existing WAN preferences and failover. Reconnect applications after changes. There is no kill switch. Traffic can use WAN if the VPN stops.
