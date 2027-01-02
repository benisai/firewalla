# 14D — IGMP proxy and multicast routing for IPTV

Use Network → LAN services → IPTV multicast. Select the primary WAN and one routed downstream LAN or VLAN. Specify a unicast provider source CIDR and an aligned 232/8 or 239/8 multicast range. Quick leave is optional for one receiver. The FireRouter IGMP configuration pattern disables every other interface. IPTV uses dynamic membership rather than permanent multicast routes.

The firewall allows link-local IGMP control messages on those two links and UDP forwarding only from the specified provider to the multicast range on the selected output. Avoid competing multicast proxies. No UPnP or general WAN forwarding is enabled.

Live check — actual IPTV joins and leaves, source filtering, third-network isolation, audit and reboot.
