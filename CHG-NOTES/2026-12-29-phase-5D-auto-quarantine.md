# Phase 5D · Automatic new-device quarantine

- Adapted Firewalla NewDeviceTagSensor's kernel enforcement and pending approval model. Reused LAN discovery, MAC validation, authenticated FireApi and the serialized Phase 5C policy helper. No appliance pairing, tag manager or cloud process is required.
- Added an opt-in dashboard switch with a review of current devices. Unknown MACs go to Pending approval. Approval persists and leaves existing manual blocks in place.
- The nftables LAN rules admit approved MACs after manual quarantine checks and record new sources before dropping them. FireApi collects pending MACs every 15 seconds, including when signed out. Same-bridge traffic remains outside router control.
- Updated interactive installation and --device-controls to validate discovery and readback in an isolated namespace. 75 local tests passed. Live kernel filtering and restart checks remain pending.
