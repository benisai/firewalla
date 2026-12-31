# Phase 10A — Openwalla dashboard redesign

Adapted the supplied DeepSeek presentation to the current Firewalla dashboard. Openwalla is the display name. Ubuntu paths, services and the administrator key stay the same.

- Added the dark sign-in screen, left drawer, fixed Dashboard and Settings tabs, responsive device cards and dark charts.
- Added clickable device, notification and rule counts. The Devices drawer badge shows pending approvals.
- Added a 12-hour timeline from the existing Ubuntu quality monitor. Gray segments have no samples. Amber indicates loss or latency of at least 125 ms. Red indicates a probe error or at least 20% loss.
- Added authenticated host metrics. CPU uses changes in CPU counters. Memory uses available memory on Linux. Load shows the one-minute average relative to core count, capped at 100%.
- Settings requests a reboot only after confirmation. The existing device helper accepts a fixed reboot request on a confirmed router outside the setup safeguard. Tests use a simulated reboot.
- Retained current VPN, DNS, NAT, backup and device behavior through 9F. The handoff referenced different backend modules. Its general service controls, process listing, reports and diagnostics were excluded from this UI change.

The interactive installer includes the new dashboard. Upgrade a confirmed router using `sudo bash install-firewalla-ubuntu.sh --dashboard`. This uses the existing cumulative network upgrade and signs out active sessions. See the [dashboard guide](../standalone/DASHBOARD.md#navigation).
