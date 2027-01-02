# 14A — Local recursive DNS with Unbound and DNSSEC validation

Open **Network → DNS upstream** and select **Unbound**. The installer uses Ubuntu’s Unbound package and dns-root-data trust anchor with Firewalla’s loopback resolver template. Fresh package installs mask the distribution listeners to avoid a port 53 conflict. The private resolver uses port 8953 and starts on selection. Existing routers need the shared DNS layer from --doh.

The local resolver uses IPv4 transport to authoritative servers and answers A and AAAA queries. Recursion is unencrypted. Before switching the shared dnsmasq upstream, the existing provider transaction checks the signed root, a deliberately invalid DNSSEC domain, UDP and TCP. Failed checks keep the old selection. Choose Router DNS to return to saved upstreams. Local and per-device filtering stay in front.

Live check — local records, blocked ads, family rules, exempt devices, DNSSEC rejection and reboot on Ubuntu.
