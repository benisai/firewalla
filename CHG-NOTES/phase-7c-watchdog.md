# Phase 7C — Local service watchdog and automatic recovery

Use `sudo bash install-firewalla-ubuntu.sh --watchdog` on a confirmed full router.
It installs the timer, runs the first check and leaves the router configuration
intact. Interactive setup enables the timer only after both trial checks pass.
The service skips a pending checkpoint and shares the installer lock.

## Recovery policy

The systemd timer runs once a minute. It adapts Firewalla's local systemd
checks from `scripts/sanity_check.sh`, reuses standalone ports and FireMain's
expiring Redis snapshot, and reads Zeek's existing capture health. No cloud
ping, Encipher, new package, hardware watchdog or host reboot is involved.

- FireRouter must return HTTP 200 for local interfaces. FireApi must return
  401 for anonymous status requests. FireMain needs a live snapshot TTL.
  Zeek's capture status must be fresh. Monitor and speed are checked for
  failed units because an idle worker is normal.
- Three consecutive bad samples of the same invocation allow a start for
  a failed unit or a conditional restart for an unresponsive active worker.
  Disabled, inactive, transitioning and configuration-error units are skipped.
  A break of 150 seconds or more resets consecutive misses.
- The watchdog allows one request per worker per five minutes and at most
  three per rolling hour, including rejected requests. Existing systemd
  restart policies and start limits still apply. Counters reset at reboot.
- Network, hardening, DNS policy, plain and native DNS, LAN web and Redis
  are report-only dependencies. An inactive dependency or failed Redis ping
  blocks recovery. FireMain waits for FireRouter. The watchdog never edits
  firewall rules, changes WAN access, resets systemd limits or restarts routing.
- Read `sudo cat /run/firewalla-watchdog/status.json` for the latest sample
  and `sudo journalctl -u firewalla-watchdog.service` for the event log.
  A recovery request is verified by subsequent samples.

## Phase 7B diagnostic correction

The supplied Ubuntu listing had three copies each of the TCP and UDP port
1054 returns. The audit warns about the four identical extra copies after
the family hooks. It still checks the LAN, gateway, protocol, redirected DNS
origin, required rule membership, guard order and terminal drop. Other extra
rules still fail. No live rules are removed. Rerun `--security` using this
installer and check again after the next scheduled reboot.

## Verification

The rebuilt installer passed staging and 206 isolated tests including Redis,
browser checks, simulated service failures, start limits, trial rollback and
the supplied duplicate-rule pattern. Live Ubuntu systemd checks, recovery
timing and reboot persistence remain pending.
