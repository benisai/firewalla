# Phase 12A — Blocked Traffic

Fresh interactive installations include the collector. On a confirmed Ubuntu
router run `sudo bash install-firewalla-ubuntu.sh --blocked-traffic` with the
current bundle. Sign back in and open [Blocked Traffic](../standalone/DASHBOARD.md#blocked-traffic).
Allow a minute for collection after a block.

- Firewalla’s ACL field and Ethernet parsing are shared with the standalone
  collector. Existing rule identities distinguish sampled blocks from allows.
  Untagged IPv4 policy drops use a shared budget. FireRouter removes the
  forwarding sampler before tearing down its chain.
- A local timer checks the terminal IPv4 and IPv6 input and forwarding drops,
  including the routed IPv6 guard when enabled. The extra LOG targets have no
  verdict. The security audit checks the sampling rule before validating the
  original rules. Setup tests installation and removal in a network namespace.
- The authenticated `GET /v1/blocked-traffic` endpoint reads a local SQLite
  archive. It returns 50 rows per page. The service keeps up to 10,000 samples
  for 30 days, discards raw messages and deduplicates overlapping reads by
  journal cursor. The system journal has its own retention settings.
- No packet payloads, remote lookups, Encipher or Firewalla cloud services are
  required. Resetting rule counters leaves the independent archive intact.

## Coverage

Custom IPv4 rules sample up to two matches per minute per rule. Other IPv4
policy drops share a 12 per minute limit with a burst of three. Each terminal
guard has its own 12 per minute budget with a burst of three. Only observed
drops appear. Earlier verdicts in other chains, DNS filtering, quarantine and
IPv6 per-device rules can be absent. Edits or deletion before collection can
prevent an old match from being attributed. Journal throttling can also omit
events. The UI reports detected gaps and collector errors.

## Ubuntu checks

```sh
systemctl list-timers firewalla-blocked.timer
sudo journalctl -u firewalla-blocked.service -n 15 --no-pager
sudo bash install-firewalla-ubuntu.sh --security
```

Check a known blocked destination from a test device and compare its rule
badge with history. Confirm allowed traffic produces no block entry. Verify
reboot persistence and router shutdown with console access. Live Ubuntu checks
remain pending.
