# Phase 10H — System diagnostics and logs

- Added a responsive Diagnostics page, a Settings link and the authenticated read-only `/v1/system/diagnostics` endpoint. Service and log data remain available when FireMain observations expire.
- Reused the watchdog unit inventory, FireRouter interface roles, FireMain link observations, Zeek status, resource and storage monitors, AlarmCore and the local alert database. No Encipher or cloud dependency.
- FireApi samples selected systemd properties every 30 seconds. It stores initial states and changes in alerts.sqlite for up to seven days and 1,000 entries. The page merges recent monitoring alarms, supports failure filtering and downloads filtered JSON locally.
- FireApi retains its existing permissions. No raw journal access, arbitrary commands, configuration dumps or restart actions are exposed.
- Added `--diagnostics`, clean installation assets and upgrade checks. Browser and automated tests cover authentication, stale data, service parsing, retention, persistence, filtering and downloads. [Ubuntu verification](../standalone/README.md#project-checklist-through-phase-10h) remains pending.
