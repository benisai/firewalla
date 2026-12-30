# Phase 7D — Database retention and storage management

The interactive installer includes Storage. Existing managed installations
through Phase 6Z or later can use `sudo bash install-firewalla-ubuntu.sh --storage`.
The upgrade uses the foundation file rollback procedure and restarts only
FireApi. Sign back in after the update. No reboot, routing changes, Encipher,
cloud service or additional package is required.

## Behavior

- The authenticated [Storage page](../standalone/DASHBOARD.md#storage) shows
  filesystem capacity, flow database size and reusable pages, record count,
  local alerts and server-wide Redis memory. Low space produces a warning.
- Default flow detail retention stays at 24 hours and 500,000 shared rows.
  Limits persist in the flow database and are excluded from configuration
  exports. A change trims history and saves preferences in one transaction.
  Older devices with retained detail remain selectable beyond the summary window.
- Existing independent limits remain in force for hourly and daily summaries,
  33 days of quota counters, seven days of device evidence, 500 alerts,
  DNS history, block statistics and Zeek logs. No global Redis eviction setting
  or key scan is required.
- FireApi runs hourly maintenance alongside normal ingestion cleanup.
  The shared score cutoff from Firewalla's OldDataCleanSensor uses milliseconds
  for quality history and seconds for speed tests. Only the two default quality
  targets and local speed results receive this additional trim. Per-interface
  readings retain their existing writer-managed TTL.
- New flow databases use incremental vacuum. Each hourly pass requests up to
  256 pages. Existing files can opt in through manual compaction. A full
  rewrite can briefly pause API requests and flow collection. There is no
  automatic full rewrite or emergency deletion of unexpired records.

## Verification

209 isolated tests passed including authenticated browser settings, retention
across reopen, traffic summaries and cleanup units. A separate 500,001-row
legacy database exercise verified the default cap and page 5,000, reduced the
limit to 50,000 and compacted the file from 68,562,944 to 5,541,888 bytes.
A simulated upgrade from 7C verified API-only restart and restoration of
previous files on failure. Live Ubuntu validation remains pending.
