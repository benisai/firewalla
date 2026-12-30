# Phase 6S — Local alerts and notifications

Upgrade a configured router with `sudo bash install-firewalla-ubuntu.sh --alerts`.
This uses the existing device controls update and restarts FireApi. Sign back in.
Fresh interactive installs include Alerts. No extra service or outbound connection is required.

## What changed

- Extracted Firewalla's alarm constructor and quarantine comparison into
  `alarm/AlarmCore.js` for the original alarm classes and the local collector.
  Device events reuse Firewalla's MAC, IP, name and quarantine fields.
- FireApi samples the existing FireMain snapshot every 15 seconds, even with no
  browser open. The first LAN scan records existing devices quietly. Pending
  approvals are surfaced immediately on that scan. Later discoveries, quarantine
  or release, and device internet block changes generate notifications.
- Three consecutive missing or stale FireMain snapshots, or three unhealthy
  Zeek readings after capture is detected, trigger a single outage alert.
  The first healthy reading generates a recovery. Brief changes between polls
  can be missed. Monitoring cannot record events while FireApi is stopped.
- The inbox, read status and collection checkpoint share a SQLite transaction
  in `/var/lib/firewalla-flows/alerts.sqlite`. Retention is 500 events and
  4,096 remembered device MACs. A randomized MAC may appear as a new device.
- Signed-in dashboards receive a banner and unread count. Read status is shared.
  No Encipher, Firewalla cloud, external push provider or browser permission is needed.

## Verification

Automated checks cover quiet discovery, deduplication, outage recovery, retention,
restart persistence, authenticated acknowledgements, mobile navigation and safe
rendering of device names. A simulated Phase 6R upgrade checked module installation.

On Ubuntu, connect a new client or block a test device under **Devices**. Allow
up to a minute for observation and dashboard refresh. Check the banner and inbox.
Undo the block, check for a separate event, mark it read and confirm read status
after reboot. Keep management access on a separate device during the test.
