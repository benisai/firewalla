# Phase 10I — Openwalla dashboard integration

Run `sudo bash install-firewalla-ubuntu.sh --dashboard` with the current installer.
On a current router the upgrade restarts FireApi and ends dashboard sessions.
Sign in again with your existing password or key.

- Merged the supplied DeepSeek layout against Phase 10A. Kept later reporting,
  diagnostics, subscriptions, updates and Settings → Administrators.
- Devices includes status cards, sort, search, approval filters and automatic
  quarantine. Open a card for details and shortcuts. The reports link opens
  the existing bookmarkable client page. Traffic totals use local hourly data.
- The VPN chooser changes only the selected device's routing preference.
  WireGuard and OpenVPN configuration remain separate router-wide actions.
- Dashboard and Network Performance share interactive hourly tooltips.
  Monitoring runs on Ubuntu. The 24-hour DNS, loss and latency charts remain.
- Notifications adds search, filters and an archive. The Security Timeline
  remains available from Notifications and the navigation drawer.

Rebuilt the installer from the repository. The supplied older installer is
excluded. Browser checks use local fixtures. Hardware verification is pending.
