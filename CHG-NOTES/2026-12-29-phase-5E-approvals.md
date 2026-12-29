# Phase 5E · Approved device management

- Added **Devices → Approved**, a searchable list of online and saved approvals. Confirm the name and MAC before revoking.
- Reused Firewalla MAC validation, device discovery, saved names, the authenticated API and the existing serialized quarantine helper. Revocation moves one approved MAC to pending and applies the LAN rules before publishing the decision.
- Reapproval leaves manual quarantine and internet blocks intact. The decision persists through router restarts and changes to the automatic quarantine switch.
- Updated the interactive installer and --device-controls upgrade. The isolated installer test checks that a revoked MAC is in the drop set when automatic quarantine is off.
- All 78 local tests passed. Live Ubuntu enforcement and reboot verification remain pending. See [test steps](../standalone/POLICIES.md).
