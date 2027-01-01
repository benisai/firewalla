# Phase 7G.3 — Change the owner password in Openwalla

On an existing full installation run `sudo bash install-firewalla-ubuntu.sh --admins`.
Sign in as owner and open **Settings → Administrators**. Enter your current
password or legacy owner key and enter your new password twice. Use 8–256
characters and a trusted network or SSH tunnel.

The local API validates both entries, checks the current credential and
derives a fresh salted scrypt verifier. The existing device helper checks
the current secret against the file on disk and replaces it atomically.
The change ends all owner sessions. Named administrators keep their keys.
Terminal recovery with `--reset-owner` still revokes all accounts.

Tests cover mismatched entries, short passwords, current password checks,
owner-only access, session revocation, named keys and restarting the API
with the saved credential. Ubuntu reboot verification remains pending.
