# Phase 10B — Historical traffic charts

- Added **Traffic History** to the Openwalla drawer and live interface panels. Select an interface or device, compare download and upload, inspect intervals and open a top device directly.
- Reused FireRouter interface UUIDs and roles, Firewalla’s intf: namespace, linkRates, flowStats interval and traffic helpers, and Zeek’s incremental connection accounting. Incoming LAN traffic counts as client upload.
- Stored one hour of minute totals and 30 days of hourly totals in the existing local SQLite archive. Existing hourly device data is reused. New interface totals use measured counter differences. No volume is inferred across restarts, counter resets, interface changes or gaps over 45 seconds.
- Added an authenticated traffic endpoint and the `--traffic-history` upgrade. Phase 10A hosts only restart FireApi. Interactive installs include the feature.
- Added automated checks for API authorization, missing devices, VLAN direction, duplicate readings, restarts, retention, IPv6 deltas, range switching and keyboard interaction. Live router validation remains on the [checklist](../standalone/README.md#project-checklist-through-phase-10b).

See [chart usage and coverage](../standalone/DASHBOARD.md#traffic-history).
