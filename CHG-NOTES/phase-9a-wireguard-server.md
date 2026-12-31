# Phase 9A — WireGuard server

Use `sudo bash install-firewalla-ubuntu.sh --wg-server` on a confirmed router or use the interactive installer. Both install wireguard-tools and exercise the kernel, peer configuration and firewall cleanup in a temporary network namespace. The server starts disabled. It shares Firewalla’s WireGuard renderer and FireRouter’s MTU and masquerade helpers. Settings and the root-only private key live in /etc/firewalla/wg-server.json and /etc/firewalla/wg-server.key respectively. Back up the key separately. The policy service restores enabled tunnels at network startup. No cloud registration.

- [ ] On Ubuntu, run `--security`, connect from outside, verify DNS and main LAN access, check optional WAN egress, reboot, revoke the peer and verify access stops.

Open WireGuard on a trusted management network. Save a free private /24 and UDP port to generate the server identity. Enter the public endpoint hostname or IPv4 address for the device template. Generate a key pair on each device, add its public key and a unique tunnel IP, then use Settings to complete the profile locally. Verify public keys independently over a trusted channel. Enable the server and forward its UDP port on any upstream router. Refresh for handshake time and transfer counters.

Peers can reach the main LAN and gateway DNS. Internet access also permits destinations on the primary WAN, including the upstream network. IPv6 stays outside this tunnel. Removing the last peer stops the server.
