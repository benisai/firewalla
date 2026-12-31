# Phase 9B — WireGuard client

Upgrade a confirmed router with `sudo bash install-firewalla-ubuntu.sh --wg-client`. This includes both WireGuard roles, also available in interactive setup. The isolated installer test checks a loopback handshake, full and split route installation and teardown. The client reuses Firewalla’s profile parser, handshake window and renderer, FireRouter’s route and policy builders and the standby route journal. The policy service restores enabled roles on startup. Back up /etc/firewalla/wg-client.json and the root-only /etc/firewalla/wg-client.key separately.

Traffic originating on the main LAN uses a masked mark and routing table 30790. Priorities 30789–30790 preserve specific main routes before VPN selection and precede WAN policies. Forwarded connections pass the device policy chain before masquerading. Only replies may return from the tunnel. The client does not open a public listener.

- [ ] On Ubuntu, connect to a remote peer, verify handshake, LAN egress, split destinations, device blocks, port-forward replies, reboot persistence and `--security`. Disconnect and check that table 30790 and both rules are gone.

In WireGuard → WireGuard client, generate a key and register its public half on the remote server. Enter the assigned tunnel IPv4 address, server public key, endpoint and UDP port. Save, connect and refresh to check the handshake and counters. Disconnect before editing.

For an existing provider profile, put a root-owned mode 0600 file at /root/provider.conf, disconnect and run this on Ubuntu. Import replaces the client identity and leaves it disconnected.

```sh
sudo env NODE_PATH=/opt/firewalla/firerouter/node_modules /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/wireguard.js import-client /root/provider.conf
```

Use one IPv4 address and one peer. A preshared key is optional. DNS and MTU directives are ignored. Hooks and unsupported directives are rejected. Refresh and review before connecting.

Use up to 16 non-overlapping IPv4 CIDRs or 0.0.0.0/0. Routing starts immediately, even before a handshake. A down peer can interrupt connectivity. Router DNS, connected networks, static routes, VLANs and IPv6 keep their existing paths. There is no kill switch. Traffic may use WAN when the client is disabled or fails to start.
