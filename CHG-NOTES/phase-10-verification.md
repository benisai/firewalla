# Phase 10 — Dashboard verification

All eight roadmap features from 10A through 10H are implemented. The [verification checklist](../standalone/README.md#project-checklist-through-phase-10h) tracks router, reboot and physical phone checks separately.

Run `bash install-firewalla-ubuntu.sh --check-dashboard` on the Ubuntu host using a bundle with the same dashboard version. The check requires no sudo, login or service restart.

- Compares the four public dashboard files served by FireApi on localhost with the bundled Openwalla assets.
- Checks that anonymous requests for the snapshot, system status, resources, traffic, app usage, security events, flows and diagnostics return HTTP 401.
- Uses a temporary staging directory and removes it on exit. It leaves installed files and router settings unchanged.

A version mismatch can mean the installed dashboard is older or newer than the bundle. An HTTP 401 confirms the login barrier only. It cannot verify authenticated data, live interface assignments or persistence across reboots.

Regression tests exercise the local FireApi fixture, a mismatched asset and an unexpected public response.
