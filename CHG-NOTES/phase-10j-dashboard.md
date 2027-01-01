# Phase 10J — Openwalla dashboard consistency

The remaining pages reuse Network Performance cards and drawer icons from
the DeepSeek design. Shared styles cover forms, tables, toggles and mobile
layouts. Existing API calls, permissions and firewall controls stay in place.

- Use the sticky section shortcuts on longer pages such as Network, VPN and Settings.
- Select Accounts in Settings to open Administrators, including the owner password form.
- Check the current page of Flows at a glance with count, sent and received cards.

Fresh installs include the new assets. For an existing installation run
`sudo bash install-firewalla-ubuntu.sh --dashboard` with the updated bundle.
The installer checks for the new navigation element. Sign in again after FireApi restarts.

The local suite passed 342 tests, including browser checks for section navigation
and flow summaries. Live router verification remains open.
