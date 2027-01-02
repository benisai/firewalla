# 15B — PPPoE WAN setup with connectivity checks and rollback

After installation use sudo bash install-firewalla-ubuntu.sh --pppoe-credentials on the router terminal. Choose PPPoE WAN under Network → LAN services. The ISP password stays in a root-only file and the runtime options file. The installer adds Ubuntu ppp and the FireRouter template.

This is an IPv4 overlay for primary LAN traffic on a confirmed router with an existing management uplink. Host DNS, management, VLAN and IPv6 paths remain unchanged. It is not a PPPoE-only bootstrap. pppd retries the session. A separate probe table tests the peer path. Only successful probes enable LAN routing after policy and NAT installation. Failed checks and service stop remove the overlay through the standby journal. Disable to restore the original route immediately. Existing VPN and WAN policy routes take precedence.

Live check — ISP login, bad password, reconnect, MTU, fallback, SSH reachability and rollback with a real PPPoE concentrator.
