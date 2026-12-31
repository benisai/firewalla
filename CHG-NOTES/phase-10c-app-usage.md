# Phase 10C — Application usage reports

- Added the Openwalla **Application Usage** page and a link from Traffic History. Rank apps by bytes, filter by category or device and inspect the top devices for each app.
- Reused the Phase 6Q app catalog, Firewalla AppTimeUsageSensor domain rules and exclusions, CategoryDomain matching, FireRouter LAN identity, Zeek flow projection and incremental byte accounting. No Encipher or cloud calls.
- Adapted per-device minute counting with a local SQLite activity mask. Device-minutes measure observations, including background traffic. Unmatched, inbound and DNS flows stay unclassified.
- Added the authenticated application report endpoint and a one-time transactional import of retained device flows. Rollups expire after one hour at minute resolution and 30 days at hourly resolution. The existing raw flow limits are unchanged.
- Updated the interactive installer and added `--app-usage`. Tested archived data import, repeated and cumulative flow updates, device scope, authorization, rollup expiry, domain exclusions and browser interactions. Physical router verification remains pending.

See [report limitations](../standalone/DASHBOARD.md#application-usage) and the [checklist](../standalone/README.md#project-checklist-through-phase-10c).
