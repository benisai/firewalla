# Interactive Ubuntu setup through Phase 5B

- Added [--interactive](../standalone/README.md#interactive-two-port-installation) to the portable installer. Existing observation and individual upgrade commands remain available.
- Choose Ethernet ports and LAN IPv4 from console or SSH. The current DHCP uplink is required. A custom LAN IP determines the /24, .100–.249 lease pool, gateway and DNS.
- Reused FireRouter profile validation, runtime Netplan overlay, dnsmasq and NAT, FireMain policies, authenticated dashboard, monitoring, speed tests, Zeek, firewall checks and Phase 5B device controls.
- The new workflow writes /etc/firewalla/safeguard-checkpoint before routing changes. One independent systemd trial replaces the separate manual approvals. Only after service checks does the five-minute timer start. Healthy completion enables router and firewall boot startup and clears the file.
- A reboot with a checkpoint restores Ubuntu networking. Installed packages, observation services, dashboard credentials and data remain. Losing SSH alone does not cause rollback. Keep console access available.
- All 67 packaged tests passed, including simulated interruption and recovery. Clean Ubuntu installation, real power interruption and post-install checks remain pending.
