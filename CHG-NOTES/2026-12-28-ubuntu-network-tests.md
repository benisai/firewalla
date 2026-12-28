# Ubuntu-run network tests

All probes originate on the Ubuntu firewall. Closing the dashboard leaves queued tests and scheduled monitoring running.

- **Internet speed** already used the Ubuntu speed worker. Firewalla's original scripts/event_collectors/speed_test.sh invokes a CLI locally. Our worker retains the local Cloudflare transfers and shared InternetSpeedtestPlugin result format.
- **Ping and DNS** follow scripts/network_monitor.sh and sensor/NetworkMonitorSensor.js. The monitor runs ten pings and five dig lookups of github.com via the selected resolver. Existing enabled monitoring includes DNS after upgrade. **Test now** also works when paused. DNS latency uses successful replies only. DNS failures and ICMP loss are reported separately.
- **LAN speed** replaces the browser worker with an Ubuntu iperf3 client. On a second trusted device, run `iperf3 -s` and allow the VM to reach TCP 5201. Enter its private IPv4 address on the dashboard. The worker checks the connected LAN subnet, supports one unassigned private NIC and rejects WAN interfaces. It measures five seconds in each direction and reports ping latency and loss. Download is toward Ubuntu. The peer can stop the server after testing.
- **Installer** adds bind9-dnsutils and iperf3, requests client-only installation and omits the browser test assets and temporary listener. Upstream Firewalla's original HTML5 files remain in the source tree.

45 packaged tests passed on macOS, including Chrome, simulated command output, invalid peers and manual runs. Verify real VM results and inspect `sudo journalctl -u firewalla@monitor -u firewalla@speed -n 40 --no-pager` if needed.
