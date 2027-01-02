# 15D — LAN bridges and link aggregation on compatible hardware

Network → LAN services → Bridge or bond creates a separate untagged LAN using two spare Ethernet ports. Leave both unmanaged, down and unnumbered. Active WAN, LAN, backup, VLAN parents, wireless and enslaved ports are excluded. Choose STP bridge for separate clients or active-backup or 802.3ad bond for a compatible switch. Configure LACP on the switch first. Never loop a bridge back to the same switch.

Adapts the FireRouter bridge and bond ip link operations and reuses the routed LAN subnet, DHCP, DNS, policy forwarding and NAT compiler. The gateway is a private /24 outside existing routes. No inter-LAN forwarding is added. Management stays on the existing interfaces. The service checks port MACs at boot and tracks interface indexes and an ownership alias for cleanup. Disable to release ports. This extra LAN is independent of VLAN-specific features.

Live check — carrier and STP, LACP negotiation, bond failover, lease, isolation, management continuity and teardown on four-port hardware.
