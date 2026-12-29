# Phase 4G — Interface traffic and mini PC setup

Run `bash install-firewalla-ubuntu.sh --preflight` on Ubuntu before installation. The report shows physical link state, drivers, private IPv4 addresses, the SSH path when known, default route, forwarding and network services. Public addresses and full configurations are omitted. On an installed system, running with sudo adds IPv4 forwarding rule counts and saved measurement counts.

The dashboard now shows receive and transmit rates for addressed interfaces, including unassigned NICs. FireMain reads Linux link statistics without requiring DHCP or routing. FireApi stores up to 24 hours of rates in the existing SQLite database. Samples use elapsed time and cumulative bytes, leaving gaps after resets or stale readings.

Internet quality retains the default-route schedule. Each eligible WAN or unassigned IPv4 interface can have its own schedule and history. These schedules are independent. Enabling both the default and a named interface can run two sets of checks. The monitor verifies the kernel route for the source IP before binding ping and dig. It skips mismatched paths. No routes, Netplan definitions, DHCP settings or interface roles are changed.

Automated verification covers the packaged dashboard, simulated Linux counters, source routing and preflight inventory. The physical two-port routing trial and restart checks are outstanding.
