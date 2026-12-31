# Phase 7F — Local administrator access

Run `sudo bash install-firewalla-ubuntu.sh --admins` on an existing Openwalla
installation. FireApi restarts and signs everyone out. Interactive installs
include the feature. The original administrator key becomes the owner key.

- **Settings → Administrators** shows active session counts and key issue dates.
  The owner can create up to 16 named administrators, disconnect sessions,
  replace keys and remove accounts. Each change requires the owner key.
  A stale list requires another review. Everyone can end their other sessions.
- All administrators can change router settings, including WAN web access,
  and reboot the router. Grant access only to trusted operators. Use the
  [SSH tunnel](../standalone/DASHBOARD.md#lan-access) for key management.
  HTTP exposes credentials and session cookies to observers.
- Reuses standalone FireApi login, throttling, origin checks, session cookies,
  Firewalla's local key generator for recovery and the existing systemd private
  state directory. No pairing, external identity provider or FireRouter changes.
  Keys contain 32 random bytes. Only digests, names, owner binding and issue
  times persist in administrators.sqlite. Named credentials stay outside
  configuration backups. Recreate them after moving to a new router.
- Each account can have eight sessions. Sessions expire after 30 minutes
  idle or eight hours total. Removing an account or replacing its key ends
  its sessions immediately. Sign out alone allows another login.

## Recovery

On the Ubuntu terminal run `sudo bash install-firewalla-ubuntu.sh --reset-owner`.
Type RESET, save the new key privately, then type SAVED. Cancelling before
activation keeps the current key. Activation replaces the systemd credential
and restarts FireApi. The new owner binding clears all named accounts on startup.
If restart fails, keep the new key and check `journalctl -u firewalla@api`.
This does not rotate Ubuntu SSH credentials.

## Verification

Local tests cover owner proof, duplicate and reserved names, stale writes,
session isolation, rotation, revocation, persistent login and changed owner
credentials. Browser coverage includes key creation and clearing on collapse.
Ubuntu install, reboot and terminal recovery remain live verification tasks.
