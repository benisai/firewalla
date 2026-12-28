# Phase 4D — Internet quality and larger flow history

## Flow retention

The existing SQLite archive now keeps up to 500,000 attributed rows across all devices for up to 24 hours. The dashboard supports 5,000 pages of 100 rows. Existing records stay in place during an upgrade. The saved device list uses index lookups to avoid reading every stored flow on each refresh.

## Internet quality

The dashboard follows the Internet quality section of [Firewalla's monitoring guide](https://help.firewalla.com/hc/en-us/articles/4413511352083-Network-Health-and-Quality-Monitoring). The original NetworkMonitorSensor and standalone monitor share ping parsing and mean and standard deviation calculations.

The installer adds iputils-ping and starts firewalla@monitor. The worker sends no pings until an administrator selects **Internet quality → Enable monitoring**. Select 1.1.1.1 or 8.8.8.8 and a 1, 5 or 15 minute interval. Each check sends ten ICMP echoes via the default route. Pause stops future tests. Settings and up to 24 hours of readings per target are stored in local Redis. Only the worker gets the additional network permissions.

The charts show median round-trip time and packet loss. Events flag any lost packets, median latency of at least 100 ms or a failed test. A silent target can reflect ICMP filtering. These tests cannot establish a WAN outage or measure throughput.

## Verification

36 packaged tests passed on macOS, including mobile Chrome controls and a Redis protocol stub for the worker heartbeat. An independent SQLite test inserted 500,001 rows, verified oldest-row eviction and read page 5,000. Live Ubuntu pings remain unverified.

On the VM, enable monitoring and allow 30 seconds for the first reading. Check `sudo journalctl -u firewalla@monitor -n 30 --no-pager` if the worker reports errors. Internet speed tests, LAN speed tests and multi-WAN selection remain separate work.
