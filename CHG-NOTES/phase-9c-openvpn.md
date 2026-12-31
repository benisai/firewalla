# Phase 9C — OpenVPN server and client

Upgrade a confirmed router with `sudo bash install-firewalla-ubuntu.sh --openvpn`. Interactive setup includes the same packages and service template. Both roles default to off. The installer checks TUN support, issues disposable certificates and tests a server/client handshake in a private network namespace.

The standalone service uses Firewalla’s vpn/Default.txt, vpn/server_config.txt and extension/vpnclient/OvpnConfig.js. FireRouter’s route, policy and NAT builders are shared with WireGuard. Enabled roles start after protected routing. No Encipher or Firewalla Cloud registration is used. The privileged service accepts a fixed local interface hook. Provider hooks, management options and external key paths are rejected. The server uses a local CA, TLS control channel encryption and a per-certificate allowlist. Removing a profile removes its unique certificate name from that list. Back up /etc/firewalla/openvpn.json and /etc/firewalla/openvpn/ together as secrets, separately from dashboard backups.

- [x] Verify generated client and server certificates, profile round trips, unsafe input rejection, API authentication and mobile controls. A macOS OpenVPN 2.7 loopback test verified TLS with null interfaces.
- [ ] On Ubuntu, verify the isolated installer handshake, connect externally, check gateway DNS, LAN and WAN scope, revoke a profile and verify reconnection fails.
- [ ] Verify provider egress, LAN device blocks, split routing, reboot, disconnect cleanup and `--security`.

#### Server setup

In **OpenVPN**, save a public hostname or IPv4 address, free UDP port and unused private /24 gateway ending in .1. Forward the UDP port to the firewall if it is behind another router. Peers get main LAN and gateway DNS access. The internet option also allows the primary WAN network. With the server disabled, issue a unique profile for each device on Ubuntu.

```sh
sudo env NODE_PATH=/opt/firewalla/firerouter/node_modules /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/openvpn.js issue Laptop
```

Transfer /root/Laptop.ovpn privately to that device. It contains a private key. Refresh the dashboard and enable the server. Revocation reconnects remaining peers and disables the server after the last peer. Use a new name for replacement profiles. Issued certificates last 825 days.

#### Client setup

Disconnect the client and place a root-owned mode 0600 provider file at /root/provider.ovpn. Import replaces the previous client profile and resets destinations to all IPv4.

```sh
sudo env NODE_PATH=/opt/firewalla/firerouter/node_modules /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/openvpn.js import /root/provider.ovpn
```

Use one IPv4 TUN remote with explicit port, UDP or TCP, inline CA, and inline certificate and unencrypted key or inline username and password. Use modern AEAD ciphers. Refresh, review the remote, save up to 16 non-overlapping IPv4 CIDRs and connect. The default 0.0.0.0/0 covers main LAN traffic except more specific main routes. Provider routes and DNS are ignored. Router traffic, VLANs and IPv6 keep their existing paths. Only one of the WireGuard and OpenVPN clients can run at once. There is no kill switch. WAN routing can resume when the tunnel stops.

Check startup with `sudo journalctl -u firewalla-openvpn@server -u firewalla-openvpn@client -n 40 --no-pager`.
