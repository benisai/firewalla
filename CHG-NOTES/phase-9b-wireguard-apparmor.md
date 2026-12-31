# Phase 9B follow-up — Ubuntu WireGuard configuration access

The original installer hid the reason for a failed server setconf in the isolated handshake test. Ubuntu 26.04's [wg AppArmor profile](https://www.mail-archive.com/ubuntu-bugs@lists.ubuntu.com/msg6274314.html) permits key and configuration reads under /etc/wireguard. The previous helper used /run.

- Use a private tmpfs at /etc/wireguard in the installer test and in the network and device services. Existing host profiles stay outside these mounts. No AppArmor policy change.
- Write a mode 0600 file in a unique directory and remove it after setconf, including on failure. Keep persistent keys in /etc/firewalla. Report the interface and recognized errors without printing raw stderr or keys.
- Retry with the updated installer and `--wg-client`. This cumulative upgrade also includes OpenVPN. The failed test ran before application replacement.

Verified with the 1.0.20250521 parser against a mock userspace interface on macOS, the regression suite and bundle check. Ubuntu namespace and AppArmor verification remains pending.
