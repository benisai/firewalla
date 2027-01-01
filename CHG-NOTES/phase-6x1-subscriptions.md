# Phase 6X.1 — Active Protect subscriptions

Run `sudo bash install-firewalla-ubuntu.sh --protect` on a current full installation.
Sign back in and open **Active Protect → Threat subscriptions**.
The existing IPsum selection and download migrate to a daily subscription.
Manual indicators and the selected protection mode stay unchanged.

Firewalla’s CategoryUpdateSensor uses Bone and CloudCache. This implementation
uses the shared Ad Block HTTPS downloader, adblockCore selection and atomic
publication, the running Ad Block service and the existing policy timer.
No new daemon, cloud account or Encipher connection is required. Each enabled
feed contacts its chosen publisher directly. Use trusted lists since a false
positive can block a shared IP for every LAN device.

See [format and controls](../standalone/DASHBOARD.md#active-protect).
Local tests cover migration, overlapping feeds, retries, expiry, schedule changes,
pause, resume, removal and dashboard interaction. Live Ubuntu timer and reboot
verification remain pending.
