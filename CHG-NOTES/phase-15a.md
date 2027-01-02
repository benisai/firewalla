# 15A — Public address changes and double NAT diagnostics

On a Phase 14 router run --phase15. In Network → LAN services enable WAN address and double NAT to opt into PublicIPSensor’s source-bound OpenDNS query every 15 minutes. The dashboard compares primary WAN IPv4 with the observed egress address. Like DoubleNatPlugin, private addresses are evidence, not proof. Source routing or intercepted DNS can affect the result. No lookup runs by default. A successful address change goes through local AlarmCore and alert retention.

Live check — direct and nested NAT, failed lookup, change notification and disabling probes on Ubuntu.
