# Phase 7G.1 — Installer hardening

Use the [fresh installation guide](../INSTALL.md) and keep the matching installer.

- After approval the wizard saves the selected features in a private,
  atomically written setup-pending.json under /etc/firewalla. A retry can
  reconcile missing policy files and reuse the monitoring settings. Conflicting
  policy edits stop setup. Successful completion removes the pending choices.
- Eight progress stages separate packages, runtime, isolated checks, workers,
  DNS and capture, routing, controls and testing. The parent terminal holds
  the generated owner key in memory until the dashboard is ready or the
  installer exits early. The summary and trial service never receive that key.
- The detached trial retains the 300-second wait and both internal audits.
  Its parent reports WAN HTTPS reachability, LAN leases and up to two client
  ping results. These checks cannot prevent saving or trigger rollback.
  Client browsing and administrator sign-in still require a real client.
- Optional public [IPsum level 8](https://github.com/stamparm/ipsum) addresses
  feed local Firewalla policy rules, alerts and diagnostics. Up to 512 public
  IPv4 addresses are accepted. The daily ad block service refreshes the list.
  The policy scheduler removes entries after 72 hours without a valid refresh.
  Manual targets and portable backups remain separate. No Encipher integration.
- A failed initial Normal list download defers filtering until the daily retry.
  Explicit mode changes cancel the retry. Invalid resolver configurations
  still fail setup. Selected DoH and family services still need working upstreams.
- Local tests cover saved choices, partial initialization, simulated service
  failures, list validation, expiration, disabled filtering, delayed clients
  and successful probes. Live Ubuntu installation and reboot remain in 7G.
