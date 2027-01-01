# Phase 10K — Compact Openwalla layout

The dashboard uses smaller cards, icons, gaps and headings at the existing
page width. Shared styles cover reports, network setup, device controls,
dialogs and Settings. Small labels stay readable and phone inputs retain
their 16px text and 44px minimum height.

On desktop, Devices uses a 44px search field, 100px summary cards and
78px minimum device rows. Rows can grow to show status badges.

Fresh installs include the stylesheet. For existing installations, run
`sudo bash install-firewalla-ubuntu.sh --dashboard` with the new bundle.
The installer compares the served CSS with the bundle after restarting
FireApi. Sign back in and refresh the page if the old layout is cached.

The Chrome walkthrough checks desktop device dimensions and exercises
phone navigation. Live hardware verification remains open.
