# Phase 10L — Interface size

Settings → System → Interface size switches the whole dashboard between
Compact (default, 85%) and Normal (Phase 10K). Desktop device summary cards
measure 85px and 100px respectively. Phone inputs and common touch controls
keep extra space. Section tracking and timeline tooltip positioning use
rendered dimensions.

The browser stores only the size preference in `openwalla.density` for
the current origin. If storage is unavailable the choice lasts until reload.
Using another address, such as a LAN IP instead of localhost, starts with
its own preference.

Fresh installs include both sizes. Run the updated installer with
`--dashboard` to upgrade. It checks the size selector and served stylesheet.
The Chrome walkthrough tests switching, persistence and device dimensions.
Live router testing remains open.
