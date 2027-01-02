# 14F — Optional local RADIUS authentication and device group assignment

Enable Local RADIUS in Network → LAN services on a trusted management LAN. Choose one AP or switch with a stable IPv4 address, a login, up to 16 station MACs and an existing device group. Read the generated credentials on the router with `sudo cat /etc/firewalla/radius-secrets.json` after enabling. The secret is for the NAS and the password is for the shared login. Neither goes to the web dashboard. Re-enabling retains the credentials. To rotate both, disable the service and move the file to protected offline storage before enabling it again.

Uses Ubuntu FreeRADIUS 3 with a dedicated configuration and the Firewalla FreeRadiusSensor post-auth tagging pattern. Only the selected NAS may access UDP 1812. Requires PAP, Message-Authenticator and Calling-Station-Id. This is for compatible local access controllers on a protected link. It does not implement EAP, WPA-Enterprise or accounting. A MAC alone is insufficient to authenticate.

The daemon runs as freerad. A restricted socket passes only allowlisted station identities to the existing group policy transaction. Group assignment must succeed before Access-Accept. Filter-Id returns group-<uid>. Membership persists after disconnect or disabling RADIUS. Remove the station from the allowlist and group to revoke that assignment. Existing quarantine stays in effect.

Local checks passed for the installer bundle, RADIUS configuration rendering, group assignment and the Chrome mobile dashboard. The local suite passed 372 tests and skipped three Redis checks and one dnsmasq check.

Live check — FreeRADIUS configuration validation, login and group enforcement from a real NAS, wrong credentials, unknown MAC, unavailable policy socket and reboot on Ubuntu.
