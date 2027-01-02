# Phase 13 — Device insights, alerts and family controls

## Install

On a confirmed two-port router, run the current bundled installer from a
local terminal or SSH. The upgrade needs the existing Firewalla network,
hardening and API services. It updates device controls, the scheduler,
capture worker, API and LAN proxy. Expect a brief monitoring gap and sign
back in after the restart.

```sh
sudo bash install-firewalla-ubuntu.sh --phase13
sudo bash install-firewalla-ubuntu.sh --check-dashboard
systemctl is-active firewalla-network firewalla-zeek firewalla@api firewalla-schedule.timer
```

Fresh interactive installs include these controls. Notifications and app
budgets start unconfigured. Suricata capture is an optional separate step.
There is no Encipher account, external discovery service or hosted approval queue.

## 13A — Device discovery and wake

Under **Devices**, open a device and expand **More information**. The capture
worker runs a filtered, receive-only tcpdump on the Zeek interface for IPv4
Bonjour and SSDP multicast. It uses a bounded in-memory cache and matches the
LAN, IPv4 address and MAC. Firewalla’s preferred-name helper keeps aliases
and DHCP names ahead of service hints. SSDP devices may advertise a service
without a friendly name. The reader never visits a device-supplied URL.

**Wake on LAN** sends the WOLSensor magic packet format to UDP 9 on a
FireRouter LAN broadcast address. Choose the correct LAN for a saved device
without a current interface. Sending a packet does not confirm wake-up.
Firmware settings, power state and AP isolation can affect delivery.

## 13B–13D — Notifications

Open **Notifications → Device alerts and exceptions**. Select a device,
enter the delays or traffic thresholds and save. Zero disables the offline
pair or a traffic threshold. Zero for the return delay means immediate.
The presence check uses local neighbor activity. Quiet devices can appear
offline. Startup, missing LAN telemetry and collection gaps reset the baseline.

An upload or total bandwidth alert requires both the configured decimal MB
threshold in the current hour and at least three times the device's average
over active hours in the previous seven days. At least three earlier hours
are needed. The alert includes up to three remote addresses from retained
flows. A traffic spike does not consume a separate quota or trigger a block.

Use **Snooze 1h** for the same event type and device. For events without a
device, it covers that type across the firewall. Choose a scope, event and
duration in the preferences panel for other exceptions. **Resume** removes
an exception immediately. Muting affects future inbox delivery. Security
events still reach the timeline and policy enforcement continues. Preferences
and pending requests live in the local alert database.

## 13E–13F — Daily app time and requests

Open **Quotas → Daily app time**. Choose a device or group, app or category
and a daily limit from 1 to 1,440 minutes. Group members share one clock.
The history reader combines existing app usage minute masks across members
and applications. Two simultaneous streams in one minute count once. This
measures observed network activity. Background traffic can count, long
flows may be reported late, and unidentified traffic may be missed.

FireApi checks usage during collection. Limits reset at router midnight.
The existing policy timer also checks grants and day boundaries every minute.
The local app policy engine reuses DNS and Zeek destinations for both IP
families. Shared addresses, existing allow rules and incomplete DNS data
can affect results. The existing IPv6 guard can restrict a device while a
blocked name has no usable AAAA result. Check **Rules → Check a connection**.
Enforcement needs working capture, policy services and a correct system clock.

After reaching a limit, open the LAN gateway dashboard from the affected
device and expand **Request extra app time** on the sign-in screen. No
administrator password is needed to submit. The main LAN listener identifies
the peer, and the API requires a unique current device and an exceeded limit.
WAN requests are rejected. A pending request expires after 30 minutes.

A signed-in administrator can refresh **Quotas** and deny or approve 5, 15,
30 or 60 minutes, capped at midnight. A grant exempts just that device and
app from its time budgets. It does not lift a manual block, schedule,
quarantine or unrelated rule. Backup exports include budget definitions
and omit temporary grants, pending requests and current usage.

## 13G — Optional local Suricata signatures

Start with trusted, single-line `alert` rules in a local file up to 8 MiB.
The following command installs the Ubuntu package if absent, masks the
distribution service on a new package installation to avoid duplicate
capture, validates the file in an isolated network namespace and installs
a separate passive service. It refuses to replace an active distribution
sensor. The service uses only the supplied signatures with `-S`. No rule
feed or updater is configured by Openwalla.

```sh
sudo bash install-firewalla-ubuntu.sh --suricata-rules ./local.rules
```

Initial capture stays off. For a supervised trial on a test router, check
available memory, CPU and Zeek health before and during representative load.
The additional sensor has a 1 GiB memory ceiling and one CPU quota.

```sh
free -h
sudo systemctl start openwalla-suricata
systemctl status openwalla-suricata firewalla-zeek --no-pager
systemctl show openwalla-suricata firewalla-zeek -p MemoryCurrent -p CPUUsageNSec
cat /run/firewalla-zeek/status.json
sudo journalctl -u openwalla-suricata -n 30 --no-pager
```

Verify a known benign test event under **Security Timeline → Intrusion**.
An event file alone does not establish sensor health. The reader imports
complete EVE alerts, tracks rotation, and caps ingestion at 512 KiB and
100 events per poll. Bursts can be truncated. It never enables IPS.

Stop a trial with `sudo systemctl disable --now openwalla-suricata`.
After checking resource headroom, enable at boot with
`sudo systemctl enable openwalla-suricata`. Reimport to change local
signatures. An already running sensor restarts on import. The previous
file is retained in `/etc/openwalla-suricata/previous.rules`. Reimport
after changing the main LAN interface.

## Verification

- [x] Automated tests for service records, magic packets, presence transitions,
  spike deduplication, muting, group minutes, time-based policy enforcement,
  request authentication, LAN and WAN header handling and EVE rotation.
- [x] Isolated installer staging, dashboard asset comparison and access checks.
- [ ] Confirm a fresh Ubuntu install, upgrade and reboot on a two-port host.
- [ ] Confirm real device advertisements, wake delivery, presence changes,
  traffic samples and a LAN request with actual routed IPv4 and IPv6 traffic.
- [ ] Validate the Ubuntu Suricata package, signature loading, EVE permissions,
  log rotation and resource use alongside Zeek before enabling at boot.
