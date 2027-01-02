# 14C — Selective mDNS discovery across VLANs with separate access rules

Under Network → LAN services → Bonjour discovery, select two different routed LANs or VLANs. FireRouter’s Avahi template limits IPv4 mDNS to the selected interfaces. Local service publishing, wide-area DNS and D-Bus are disabled. Only subnet-scoped multicast UDP 5353 with TTL 255 gets a host exception. No forwarding or service access rule is added. Use the existing segmentation editor to permit a specific service independently.

The installer masks new package listeners. An existing system Avahi instance must be resolved before enabling reflection. Discovery discloses service metadata in both directions.

Live check — discovery across the pair, isolation of a third VLAN and denied service connections until explicitly allowed.
