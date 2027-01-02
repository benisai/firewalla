# 15F — Multiple active outbound VPN profiles with independent routing and failover

Network → LAN services supports three concurrent outbound WireGuard slots, one per distinct routed VLAN. Install separate root-only /etc/firewalla/vpn1.conf through vpn3.conf files as described in 15E, with different keys and addresses. Enable the backup VLAN first, then select its slot under Fallback VPN. Slots require matching IP families and a tunnel resolver on the backup when using tunnel DNS. Remove references before editing a backup. No fallback chains.

Each slot owns its link, policy table, firewall and NAT state. The ten-second poll uses Firewalla wgProfile’s handshake freshness window (170 seconds with a 25-second keepalive). It prefers the primary, moves routing and DNS together to the selected peer and restores primary when fresh. Existing connections may break. This checks tunnel handshakes, not internet reachability. Keep the kill switch enabled to disallow WAN fallback when both peers fail. Existing main-LAN WireGuard and OpenVPN controls remain separate. Mixed-protocol pools are outside these slots.

A replaced peer interface invalidates the old route journal even if its name is unchanged. The slot restores its guard before switching paths. Local validation covered the profile parser, DNS and route selection, installer staging and the mobile dashboard regression.

Live check — independent public IPs and DNS on three VLANs, primary loss, failback, both down, restart and packet captures on both IP families.
