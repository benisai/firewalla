# 15C — Weighted multi-WAN load balancing alongside existing failover

Configure Failover first, then Network → LAN services → Weighted WAN routing. Choose relative weights from 1 to 255. The FireRouter multipath argument layout runs in a separate main LAN IPv4 lookup after explicit WAN and VPN preferences. More specific routes stay local. Host traffic, DNS and VLANs retain the existing failover behavior. PPPoE and weighted mode are mutually exclusive.

Linux ECMP normally hashes address pairs. Weights approximate distribution over many pairs. A path change can interrupt established sessions. Failed, stale or missing checks remove the overlay on the next ten-second poll. It resumes after primary recovery and verified failback.

Live check — affinity, relative distribution, both link failures, DNS, policy precedence, stop and reboot with two providers.
