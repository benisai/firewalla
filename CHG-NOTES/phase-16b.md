# 16B — Add versioned network and optional service backup, restore preview, interface remapping and a separate secret recovery procedure. Complete the 11D replacement-router drill.

The encrypted backup now carries a version 2 topology attachment. Version 1 still supports policy restore. Use --network-preview to inspect role mapping, spare NICs, controller edits, occupied sections and deferred settings. Network and service recovery are separate console-confirmed operations. They refuse to replace occupied sections, replay validated controller edits in order and reverse completed edits on error. NAT starts disabled. IPv6 host rules and NTP redirection require review after reboot. Secrets and management access stay separate.

Follow the [replacement drill](../standalone/OPERATIONS.md#replacement-router-network-recovery) on isolated hardware. No live 11D recovery is claimed.

Live check — restore on an isolated replacement, deliberately fail one edit, verify rollback, reissue secrets, reboot and record 11D evidence.
