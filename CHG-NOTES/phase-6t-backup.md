# Phase 6T — Configuration backup and restore

Use the Phase 6T Ubuntu installer over SSH or the console on a confirmed, hardened
router. Restore requires the Phase 6R or newer policy engine. The commands run from the installer bundle.
No separate installation, browser upload, Encipher account or cloud storage is required.

## Create and check a backup

```bash
sudo bash install-firewalla-ubuntu.sh --backup home.fwb
sudo bash install-firewalla-ubuntu.sh --verify-backup home.fwb
```

Choose a unique passphrase of at least 12 characters. Keep it in a password manager.
Verification decrypts the file, validates the settings and prints a summary without
applying changes. Existing backups are never overwritten. Omit the filename to
create a timestamped `firebackup*.fwb` in the current directory. Copy the file
and installer off the router before reinstalling Ubuntu. For example, on a Mac
when the file is in the Ubuntu user's home directory, run
`scp pi@10.0.5.252:home.fwb ./` using the router's current SSH address.

## Restore

1. On a replacement router, finish interactive setup and its safeguard first.
   Use the same LAN gateway and subnet. Match the Ad Block and DNS policy services,
   including native family filtering and DoH support if used. Physical NIC names
   can differ. The monitor settings follow the WAN and LAN roles.
2. Copy a trusted backup to a writable directory. Keep console access available,
   pause dashboard edits and connect through a management path independent of the
   affected LAN devices. Restoring quarantine can cut off a device.
3. Run `sudo bash install-firewalla-ubuntu.sh --restore home.fwb`. Review the
   summary and type `RESTORE` to replace the supported settings. The installer
   first creates `home.fwb.before-<timestamp>.fwb` with the same passphrase.
4. Refresh the dashboard, inspect groups and rules, and verify DNS, DHCP and
   connectivity from a LAN client. To undo, use the same restore command on the
   recovery copy. Keep the file until settings have been verified after reboot.

## Coverage

- Includes device names, manual policies, internet blocks, quarantine, approvals,
  pending devices, schedules, groups, custom and application rules, Smart Queue,
  network quality preferences, Ad Block lists and subscriptions, DNS policies,
  family protection, SafeSearch and DoH provider selection.
- Saves the network profile for validation and interface mapping. The destination
  retains its NIC assignments, WAN settings, DHCP configuration, firewall hardening,
  SSH rules, web access settings, administrator key, services and boot settings.
- Omits leases, learned addresses, flow and DNS history, notifications, counters,
  raw Redis data and credentials. There is no import of legacy appliance archives.

## Implementation and limits

The installer follows the timestamp and passphrase conventions in
`scripts/fire-backup`. The standalone format uses Node's scrypt and AES-256-GCM,
a random salt and nonce, a 64 MiB limit and a new private file. The passphrase
is read from the terminal. The restore path uses fixed file destinations,
FireRouter's Ubuntu renderer, Firewalla's policy compiler, schedule, group,
quarantine and QoS logic, existing DNS and subscription validators, and the
local Redis host rename helper.

The installer locks policy and DNS updates and reverses completed operations on
handled failures. Multiple files and live services cannot commit atomically.
After power loss or an incomplete rollback, inspect the router from the console
and use the recovery copy. No automatic reboot or network reconfiguration occurs.
The packaged tests cover simulated services. Live Ubuntu recovery remains pending.
