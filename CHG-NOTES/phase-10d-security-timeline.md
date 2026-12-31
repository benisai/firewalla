# Phase 10D — Security event timeline

- Added a read-only Openwalla timeline with priority counts, time and event filters, text search, expandable details, device filtering and newest-first pagination.
- Reused AlarmCore, the local observation checkpoint, Active Protect and intrusion detection alarms, device policy transitions and FireRouter interface UUIDs. No Encipher, external lookups or cloud services.
- Imported eligible local alerts once. Stored timeline entries in alerts.sqlite with a 30-day and 10,000-event limit. The 500-entry inbox and acknowledgement behavior remain separate.
- Added the authenticated /v1/security-events endpoint before the FireMain snapshot check. The page can show recorded outages during an interruption.
- Included the update in interactive installs and the `--security-timeline` upgrade. Existing 10A or later installations restart only FireApi.
- Automated coverage includes login, input validation, filtering, same-time pagination, migration, persistence, retention and mobile navigation. Physical router testing remains on the [checklist](../standalone/README.md#project-checklist-through-phase-10g).

See [Security Timeline](../standalone/DASHBOARD.md#security-timeline) for scope and priority definitions.
