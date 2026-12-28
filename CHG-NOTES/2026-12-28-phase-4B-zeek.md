# Phase 4B — passive Zeek capture

The Ubuntu installer now accepts an optional capture interface. On the single-NIC VM, run the updated installer with the following option.

```sh
sudo bash install-firewalla-ubuntu.sh --zeek auto
```

Auto requires one up interface excluding loopback. After adding USB Ethernet, use `ip -br link` and replace `auto` with the LAN interface name. Capture sees only traffic reaching that interface. Routing stays disabled. The existing dashboard key is preserved. The dashboard shows capture health. Per-device flow history is planned for Phase 4C.

## Changes

- The installer downloads zeek-8.0-core using a temporary signed APT source with a pinned key. Existing installations of that package are reused. Plan package updates separately since the source is removed.
- Staging copies Firewalla's heartbeat, long-connection, well-known-server-ports, DNS MAC and VLAN scripts unchanged from `platform/all/hooks/before_bro`. The standalone policy adapts Gold's local.bro and skips appliance startup, ZSSIDS, cloud lookups and Encipher.
- The separate systemd service replays a synthetic DNS exchange before live capture. It checks JSON connection, DNS, MAC and heartbeat output. The installer waits for a live heartbeat before enabling the service at boot.
- Private logs in `/var/log/firewalla-zeek/` can contain browsing metadata. Rotation runs every 15 minutes. Checks every 15 seconds remove rotations older than 24 hours or over the 512 MiB budget, oldest first. Capture stops if active logs still exceed budget or free space falls below 1 GiB. Memory limits are 512 MiB soft and 768 MiB hard.

## VM checks

```sh
sudo journalctl -u firewalla-zeek -n 30 --no-pager
cat /run/firewalla-zeek/status.json
systemctl show firewalla-zeek -p MemoryCurrent -p CPUUsageNSec
sudo ls -lh /var/log/firewalla-zeek/
```

Check for conn.log, dns.log, http.log and ssl.log after matching traffic. Repeat after reboot. To stop capture and disable automatic startup, run `sudo systemctl disable --now firewalla-zeek`. Existing logs remain on disk.

The bundle passed integrity checks and 25 tests on macOS. Ubuntu installation, actual Zeek replay, live traffic and resource measurements remain unverified.
