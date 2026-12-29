# Phase 6F — Device DNS policy

## Upgrade

Run `sudo bash install-firewalla-ubuntu.sh --dns-policy` on a managed router.
The upgrade preserves the blocklist and mode, including off. If the installer
reports pending attachment, reboot once with routing and hardening enabled.
No reboot is required for subsequent policy changes.

## Controls

Run these commands on Ubuntu. Substitute the device's current Wi-Fi MAC.

```bash
ad=/opt/firewalla/standalone/adblock.sh
sudo "$ad" status
sudo "$ad" devices
sudo "$ad" device 02:00:00:00:00:01 off
sudo "$ad" device 02:00:00:00:00:01 on
sudo "$ad" device 02:00:00:00:00:01 inherit
```

The last three commands illustrate alternatives. Inherit removes the override.
A randomized MAC change creates a new identity. Configuration persists in
`/etc/firewalla/adblock/devices.json`.

| Command after the script name | Behavior |
| --- | --- |
| `enable` or `local` | Load Normal or local block rules for the filtered resolver |
| `disable` | Clear the master filter, including for explicitly enabled devices |
| `default on` | Filter devices without overrides, the initial setting |
| `default off` | Filter only explicitly enabled devices while lists are active |
| `protect on` | Redirect routed LAN IPv4 TCP and UDP port 53, initially on |
| `protect off` | Apply device selection only to gateway DNS queries |
| `encrypted on` | Drop forwarded LAN TCP and UDP port 853, including exempt devices |
| `encrypted off` | Leave port 853 alone, the initial setting |

Port 853 blocking can interrupt clients configured to require Private DNS.
DNS over HTTPS on 443, other ports, VPN tunnels and traffic switched entirely
within the LAN are outside this protection. IPv6 forwarding stays disabled.
The IPv4 DNS listeners serve both A and AAAA records.

## Implementation and checks

The appliance and Ubuntu share AdblockPlugin's true, null and false policy
mapping. The worker reuses Firewalla's Rule builder, getDNSRedirectChain,
FireRouter's upstream DNS selection and the existing quarantine MAC validator.
The filtered gateway stays on 53. A DNS-only dnsmasq on 1053 has a separate
cache and no DHCP. The input guard checks the original destination port,
DNAT state and source MAC, including on previously tracked connections.
An exemption does not grant forwarding or override ingress quarantine.

The installer tests rule installation, replacement and removal in an isolated
Linux network namespace. It starts the policy after the confirmed router and
hardening services. Redirection is inactive until that service starts. Failed
activation disables the policy and leaves the primary DNS service running.
Device edits validate both tables before applying them and restore previous
rules on a commit or persistence failure.

Local checks covered simulated upgrades, rollback and filtered versus exempt
A/AAAA answers over TCP and UDP with loopback dnsmasq. Linux packet routing
and reboot still need a live Ubuntu check.

1. Check `systemctl is-active firewalla-dns-policy firewalla-dns-plain`.
2. Add a temporary test domain to the local block file and apply the active list.
3. From a LAN client, compare queries to the gateway and an external DNS IP
   with that MAC on and off. Use new queries to avoid cached results.
4. Check `sudo iptables -t nat -nvL FW_PREROUTING_DNS_DEFAULT` for hits.
   Direct client queries to gateway port 1053 should fail.
5. Restore inherit, remove the test entry and reapply. Confirm settings after reboot.
