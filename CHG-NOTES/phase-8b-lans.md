# Phase 8B — Multiple IPv4 LAN networks

Run `sudo bash install-firewalla-ubuntu.sh --lans` on a confirmed 6Z or
later router with device controls. This includes 8A. The installer restarts
FireRouter, FireMain and FireApi. The main network, firewall and Zeek services
stay up. Sign back in and follow the [VLAN setup guide](../standalone/DASHBOARD.md#vlans).

## Implementation

- Existing 8A definitions stay unnumbered until **Route IPv4** is selected.
  Each enabled routed tag gets a private /24 and an editable DHCP range.
  The dashboard suggests .100 through .249. The gateway is also the DNS server.
- FireRouter's Ubuntu renderer validates the gateway and pool and generates
  dnsmasq settings. The controller checks for overlap with configured VLANs
  and current routes. Each instance has its own lease file, PID and DNS cache.
  The upstream resolver is Ubuntu's 127.0.0.53 stub.
- The original forwarding and masquerade builders are shared with the
  primary router. A VLAN passes through FIREWALLA_POLICY before WAN access.
  Only established or related traffic is admitted in the reverse direction.
  No cross-LAN forwarding or new web administration exception is installed.
- The existing policy socket and lock serialize edits. The link manager
  rolls back a failed edit and attempts to restore the previous LAN service.
  The systemd template starts per configured tag and stops before the main
  network is torn down. Saved definitions remain in /etc/firewalla/vlans.json
  outside the configuration export.
- FireRouter reads readiness markers. FireMain uses the existing lease and
  neighbor discovery logic for each monitored LAN and merges devices by MAC.
  The local audit checks expected service state, firewall rules and NAT.
  No Encipher, Firewalla cloud or additional npm packages are used.

## Limits and verification

Main-LAN DNS policies, custom DoH selection and per-VLAN Zeek flow accounting
are outside this update. VLANs use the existing LAN trunk and WAN. Additional
physical LAN ports and configurable cross-network rules are not included.

221 isolated tests passed on macOS. Both generated configurations passed
dnsmasq 2.93 syntax checks with DHCP support. Simulated service and installer
failures exercised rollback. A repeat upgrade also passed. The installer
tests VLAN creation, IP assignment, dnsmasq syntax and firewall operations
in a disposable Linux network namespace. Live Ubuntu service startup,
tagged DHCP/DNS, client traffic and reboot testing remain pending.

For VLAN 30, check `sudo systemctl status firewalla-vlan@30 --no-pager`,
`sudo cat /run/firewalla-network/vlan-30.leases` and
`sudo bash install-firewalla-ubuntu.sh --security`.
