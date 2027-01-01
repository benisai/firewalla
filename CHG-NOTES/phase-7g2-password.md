# Phase 7G.2 — Openwalla owner password

Fresh interactive installs ask for a hidden, confirmed 8–256 character
dashboard password before final approval. The password is independent of
Ubuntu and SSH. Setup stores only a salted scrypt verifier in the existing
root-only systemd credential file. It never displays the password. A retry
keeps the credential. The 300-second networking safeguard is unchanged.

The API accepts legacy owner keys and named administrator keys. The login
form preserves spaces. The owner can confirm account changes with the same
password used for login. Use a trusted LAN or SSH tunnel because dashboard
HTTP is unencrypted.

To convert an existing installation, first run `--admins` with the new
installer. Then run `--reset-owner` from a trusted interactive terminal.
Confirm RESET and enter your new password twice. This removes named accounts
and ends active sessions. The optional observation-only lab installer still
generates a key.

Tests cover cancellation, mismatch and length validation, credential file
permissions, Python-to-Node verification, login and named administrator
creation. A full fresh Ubuntu installation remains a hardware test.
