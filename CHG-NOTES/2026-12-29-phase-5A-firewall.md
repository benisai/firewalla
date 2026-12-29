# Phase 5A · Host firewall and IPv6 protection

The dual-NIC baseline passed DHCP, IPv4 NAT, dashboard device and flow checks,
and a Pixel Wi-Fi speed test with cellular off. These checks preceded hardening.

- Added [an opt-in installer mode](../standalone/NETWORK.md#phase-5a) for a confirmed router. No Netplan changes, router restart, new cloud service or Zeek reinstall.
- Adapted FR_INPUT from firerouter/scripts/prepare_network_env.sh using net2/Iptables.Rule and the existing Ubuntu profile renderer. Allowed packets return to the host's remaining rules.
- IPv4 permits loopback, established and related traffic, WAN DHCP replies, LAN DHCP, gateway DNS and rate-limited LAN gateway ping. New SSH is scoped to one upstream IPv4 and port. Existing IPv4 forwarding and policy chains are unchanged.
- IPv6 drops all forwarding. Host exceptions include loopback, tracked replies, DHCPv6 replies on WAN, ICMPv6 errors, neighbor discovery, WAN link-local router advertisements and multicast listener queries. No routed IPv6, prefix delegation or protection between peers on the same LAN. See [ICMPv6 guidance](https://www.rfc-editor.org/rfc/rfc4890).
- The installer checks apply and rollback with unshare. Both families use [restore test and noflush modes](https://man7.org/linux/man-pages/man8/iptables-restore.8.html) before live changes. Each family commits separately. systemd cleans up journaled chains on failure, timeout or stop. Avoid concurrent firewall managers.
- Confirmation saves approval for the profile and rules in /etc/firewalla/hardening.json. Boot requires the guard before routing. Check both services after reboot. A failed guard start can leave the host unfiltered.
- 56 local tests passed including simulated partial failure and cleanup. Ubuntu kernel, timed recovery, fresh SSH, client connectivity and reboot checks remain pending.
