# Phase 6Y — Local intrusion detection and prevention

Fresh installs include monitoring. On a 6X router run
`sudo bash install-firewalla-ubuntu.sh --intrusion`. The upgrade restarts the
dashboard API and active Zeek capture. Sign back in and open **Intrusion Detection**.

## What triggers an alert

The local Zeek reader collects up to 4,096 recent zero-payload TCP failures
(REJ, S0 and RSTOS0) separately from usage. The API checks the last two minutes
every 15 seconds, even while signed out. It requires fresh LAN capture, a current
device MAC and IPv4 address on that LAN, and a public IPv4 destination.

| Observed from one device | Prevent mode response |
| --- | --- |
| 15 different failed TCP ports on one host | Block new forwarded TCP connections from that MAC to that host |
| 25 different hosts failing on one TCP service (22, 23, 445, 3389 or 5900) | Block new forwarded TCP connections from that MAC to that port across destinations |

Monitor is the default. Alerts suppress repeats for ten minutes per device and
target. Legitimate connection failures can trigger these thresholds. Only enable
Prevent after reviewing local activity. Recent observations can still trigger a
rule when switching into Prevent.

## Integration and limits

- Shared the original BroDetect failed-state check and BroNotice port-scan message through `net2/zeekRecords.js`. Reused the local AlarmCore store, Firewalla Rule builder and atomic policy updates. The thresholds and outbound response are standalone logic.
- No Encipher, cloud, active probes or new daemon. This covers outbound TCP scan patterns visible on the monitored LAN. It excludes payload signatures, inbound WAN analysis, same-switch traffic, UDP and IPv6. Delayed or missing logs can hide short bursts.
- Each temporary rule matches new connections for ten minutes. The kernel time match limits its lifetime independently of scheduler cleanup. Existing manual exceptions take precedence. Up to 64 temporary rules can be active. A rule installation does not establish that packets were dropped.
- Switching to Monitor or Off clears temporary rules. The selected mode persists in `/etc/firewalla/intrusion.json` and encrypted backups. Temporary rules are runtime-only and clear on router restart or policy reload. Earlier backups default to Monitor.

## Checks

Packaged tests use synthetic Zeek records and exercise matching, alert suppression,
mode changes, stale requests, failure rollback and expiry. The 6X upgrade simulation
uses service stubs. On Ubuntu, verify the live capture indicator and select Prevent
to run the kernel rule syntax check. Compare temporary rules with
`sudo iptables -nvL FIREWALLA_POLICY` during a lab event and after expiry.
