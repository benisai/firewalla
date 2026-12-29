# Phase 3B · Optional two-port IPv4 routing

Use a dedicated Ubuntu mini PC or lab VM with local console access and two Ethernet
adapters. Start with `bash install-firewalla-ubuntu.sh --preflight`. The default
route and SSH interface can be the same port. Verify cabling before choosing
roles. Keep the spare port disconnected until it is linked to an isolated client. Keep the WAN behind an existing firewall. This service changes host
networking and IPv4 forwarding. Use the optional Phase 5A trial below for host filtering and IPv6 protection.
Do not attach LAN to a network that already has a DHCP server.

The default observation services stay unprivileged. Only firewalla-network.service
runs the network helper. It requires systemd-networkd, Netplan, iproute2,
iptables, procps, dnsmasq-base and Node 24. Automatic DNS uses Ubuntu's
systemd-resolved stub, which follows host DNS selection. Do not run another
dnsmasq instance on the LAN. Use an unaddressed LAN and an unaddressed or
DHCP WAN. IPv4 forwarding must be off and the iptables FORWARD chain empty.
Use dedicated NICs without conflicting Netplan definitions. Netplan merges
the temporary overlay with existing settings and applies host-wide.

## Preview without privileges

Start with [the example](../firerouter/network/ubuntu.example.json). Use
the actual interface names throughout the document. For a static WAN set
`dhcp` to false, add `ipv4` (CIDR) and `gateway` on the WAN, and replace
the LAN DNS object with `{"nameservers":["192.0.2.53"]}` using a reachable
upstream. The LAN DHCP pool must exclude the router address.

```sh
node firerouter/core/ubuntu.js firerouter/network/ubuntu.example.json
node --test firerouter/test/ubuntu.test.js
```

## Trial on Ubuntu

Install a fresh [Phase 3A stage](README.md) containing the Phase 3B files.
From the Ubuntu console, with your edited profile saved as network.json, run

```sh
sudo install -d -m 0755 /etc/firewalla
sudo install -m 0600 network.json /etc/firewalla/network.json
sudo install -m 0644 /opt/firewalla/standalone/firewalla-network.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start --no-block firewalla-network.service
sudo journalctl -u firewalla-network.service -n 30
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
sudo /opt/firewalla/bin/node --no-addons /opt/firewalla/firerouter/core/ubuntu-network.js confirm
```

Confirmation stores the exact profile digest in /etc/firewalla/confirmed. Identical
profiles skip the wait on later starts. It does not enable boot startup.
Only enable the unit after testing rollback and a successful trial.

Stopping the unit, activation failure or a timeout triggers cleanup via
ExecStopPost. Use `sudo systemctl stop firewalla-network.service` for manual rollback.
Verify addresses, routes, forwarding and the journal from the console. If
cleanup fails, inspect /run/firewalla-network/undo.json before retrying. Reboot
clears the runtime overlay. Do not enable the unit at boot while testing.

## Phase 5A

Start with a confirmed, running two-port router. Keep the upstream firewall and
console available. Reserve your SSH client's IPv4 address upstream. New SSH
connections will be limited to that source and port on the WAN. A shared NAT
address may represent multiple clients. SSH authentication remains necessary.
FireApi stays on loopback. [LAN HTTP](DASHBOARD.md#lan-access) uses a separate LAN-only listener. Other new inbound host services, including
IPv6 SSH, are blocked except for the network services described in the change note.

From the existing IPv4 WAN SSH session, run the new installer in your home directory.

```sh
sudo bash install-firewalla-ubuntu.sh --harden "$SSH_CONNECTION"
sudo systemctl status firewalla-hardening --no-pager
```

The installer checks both rule sets and rollback in a temporary network namespace.
Wait for the live trial to reach the pending state with
`sudo test -s /run/firewalla-hardening/pending && echo ready`.
Keep this session open. Within 180 seconds open a **new** connection from the
same computer using `ssh -S none pi@10.0.5.252` (substitute your WAN address).
Verify Wi-Fi DNS and internet access. In the new session run

```sh
sudo bash install-firewalla-ubuntu.sh --confirm-hardening "$SSH_CONNECTION"
sudo systemctl is-active firewalla-hardening firewalla-network
sudo iptables -nvL FIREWALLA_IN
sudo ip6tables -nvL FIREWALLA6_IN
sudo ip6tables -nvL FIREWALLA6_FWD
```

During a trial, stop firewalla-hardening or let it expire to undo only its rules.
Check `sudo journalctl -u firewalla-hardening -n 30` for failures. Confirmation
enables the firewall at boot. It also makes routing require a successful firewall
start, leaving the router's own boot setting unchanged. Check it with
`systemctl is-enabled firewalla-network`.

After confirmation, use the console to change management addresses or the
network profile. Run `sudo systemctl disable firewalla-hardening` **before**
`sudo systemctl stop firewalla-hardening` to remove the router dependency
first. This removes host filtering. Keep upstream protection in place and repeat
the trial promptly. A changed network profile or ruleset requires a new trial.
