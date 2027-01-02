# 16A — Compare live firewall rules, routes, DNS paths and kill switches against configured policy on the primary LAN, VLANs, guest, bridge, bond and VPN. Test both IP families and reconnects.

Run sudo bash install-firewalla-ubuntu.sh --security on the confirmed router after installing --phase16. The existing host, DNS hook, forwarding, NAT and IPv6 audits now compare LAN gateways, connected routes, UDP/TCP DNS binds, spare-port ownership, weighted and PPPoE paths, VLAN VPN peer selection and both routing families. Guest, quarantine and VPN nftables use the original compilers in a private network namespace. The audit only reads the live namespace. Dynamic lease contents are excluded.

Repeat after disconnect, reconnect and reboot once the ten-second service poll settles. A stale handshake may take 170 seconds. Match controlled client DNS and flow evidence against policy counters, including strict VPN outage, guest expiry, denied inter-LAN forwarding and device approval. Kernel state alone cannot establish end-to-end filtering. See the post-15 audit for the test sequence.

Live check — primary LAN, VLAN, guest, bridge, bond, both VPN families, DNS resolution, reconnects and cold boot.
