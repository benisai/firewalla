# 15E — VPN routing and DNS selection by VLAN with IPv6 and kill switch checks

Install a provider configuration locally with sudo install -o root -g root -m 600 ~/provider.conf /etc/firewalla/vpn1.conf. In Network → LAN services → VLAN VPN 1 choose a routed non-guest VLAN, DNS and kill switch. Use a numeric IPv4 endpoint, one IPv4 address, optional IPv6 address, full default AllowedIPs for each family and an IPv4 DNS address. No provider hooks. Disable before replacing a profile.

Reuses Firewalla wgProfile, clientPlan, key handling, handshake age and the FireRouter policy and IPv6 chains. The independent WireGuard tunnel takes precedence over VLAN WAN preferences. Dual-stack needs an IPv6-enabled VLAN and provider IPv6. NAT66 translates to the tunnel address. Tunnel DNS redirects IPv4 port 53 and blocks access to the local DNS listener, including IPv6. This skips local DNS filtering. Router DNS uses the normal resolver. Strict mode requires tunnel DNS, blocks other forwarded paths before VLAN addressing and remains installed through worker failure. Without it, unavailable families or lost handshakes can use normal WAN. A handshake proves peer reachability only.

Live check — boot and tunnel failure captures on IPv4 and IPv6, both DNS modes, policy enforcement, kill switch and recovery.
