# Phase 3B · Optional two-port IPv4 routing

Use a dedicated Ubuntu **lab VM** with console access and two isolated Ethernet
adapters. Keep the WAN behind an existing firewall. This service changes host
networking and IPv4 forwarding. It does not protect host services or manage IPv6.
Do not attach LAN to a network that already has a DHCP server.

The default observation services stay unprivileged. Only isai-network.service
runs the network helper. It requires systemd-networkd, Netplan, iproute2,
iptables, procps, dnsmasq-base and Node 24. Automatic DNS uses Ubuntu's
systemd-resolved stub, which follows host DNS selection. Do not run another
dnsmasq instance on the LAN. Use an unaddressed LAN and an unaddressed or
DHCP WAN. IPv4 forwarding must be off and the iptables FORWARD chain empty.
Use dedicated NICs without conflicting Netplan definitions. Netplan merges
the temporary overlay with existing settings and applies host-wide.

## Preview without privileges

Start with [the example](../isai-firerouter/network/ubuntu.example.json). Use
the actual interface names throughout the document. For a static WAN set
`dhcp` to false, add `ipv4` (CIDR) and `gateway` on the WAN, and replace
the LAN DNS object with `{"nameservers":["192.0.2.53"]}` using a reachable
upstream. The LAN DHCP pool must exclude the router address.

```sh
node isai-firerouter/core/ubuntu.js isai-firerouter/network/ubuntu.example.json
node --test isai-firerouter/test/ubuntu.test.js
```

## Trial on Ubuntu

Install a fresh [Phase 3A stage](README.md) containing the Phase 3B files.
From the Ubuntu console, with your edited profile saved as network.json, run

```sh
sudo install -d -m 0755 /etc/isai
sudo install -m 0600 network.json /etc/isai/network.json
sudo install -m 0644 /opt/isai-firewalla/standalone/isai-network.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start --no-block isai-network.service
sudo journalctl -u isai-network.service -n 30
```

The service loads [local policies](POLICIES.md) before starting dnsmasq. Install the matching Phase 3C unit and code together.

The service installs a temporary /run/netplan overlay and a dedicated IPv4
forwarding chain. LAN sources may leave via WAN. Only established or related
return traffic is admitted. All other IPv4 forwarding is dropped. A separate
dnsmasq process serves the LAN. Active roles appear at
`http://127.0.0.1:8837/v1/config/interfaces` when the observer is running.

Once dnsmasq starts, check the LAN client's lease, DNS resolution and outbound
connectivity. Confirm within 120 seconds from the host console with

```sh
sudo /opt/isai-firewalla/bin/node --no-addons /opt/isai-firewalla/isai-firerouter/core/ubuntu-network.js confirm
```

Confirmation stores the exact profile digest in /etc/isai/confirmed. Identical
profiles skip the wait on later starts. It does not enable boot startup.
Only enable the unit after testing rollback and a successful trial.

Stopping the unit, activation failure or a timeout triggers cleanup via
ExecStopPost. Use `sudo systemctl stop isai-network.service` for manual rollback.
Verify addresses, routes, forwarding and the journal from the console. If
cleanup fails, inspect /run/isai-network/undo.json before retrying. Reboot
clears the runtime overlay. Do not enable the unit at boot while testing.
