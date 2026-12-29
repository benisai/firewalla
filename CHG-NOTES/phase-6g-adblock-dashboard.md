# Phase 6G — Ad Block dashboard

Use `sudo bash install-firewalla-ubuntu.sh --adblock-ui`. The upgrade keeps the
current lists and mode, reapplies DNS policy and updates the authenticated API
and dashboard. It restarts the API and briefly restarts active Zeek when the
reader changes. Routing stays up. Reboot if the installer reports pending DNS
attachment. See [dashboard instructions](../standalone/DASHBOARD.md#ad-block).

## Local implementation

The new service receives fixed operations over a group-restricted Unix socket.
It runs the existing Phase 6E and 6F commands. List edits preserve comments,
use validated names and restore the prior file when activation fails.
The API exposes no command strings, file paths or user-selected download URLs.

Firewalla's ACLAuditLogPlugin uses tagged DNS events. AdblockPlugin shares its
hit validation and reset cutoff with this implementation. Ubuntu's resolver
does not supply appliance tags. The Zeek reader retains a bounded minute of
negative DNS observations. The worker checks the active LAN, device override,
DNS destination, closest matching rule, exceptions and configuration timestamps.
Estimated hits are deduplicated in /var/lib/firewalla-adblock/hits.sqlite.
The archive holds up to 100,000 events for seven days. It does not backfill
earlier traffic. Reset persists a cutoff to prevent replay.

The [Firewalla dnsmasq fork](https://github.com/firewalla/dnsmasq) has the
[custom option parser](https://github.com/firewalla/dnsmasq/blob/main/src/option.c).
FireRouter also ships an x86-64 binary in firerouter/platform/gold/bin/dnsmasq.
Neither replaces Ubuntu dnsmasq in this release. Confirm the build, audit log
format and compatibility before considering a switch.

## Verification

Local tests covered the mobile dashboard, authentication, command validation,
exceptions, rollback, repeated snapshots and reset. The upgrade simulation
used mocked host services and the socket check used a simulated DNS command.
On Ubuntu, check firewalla-adblock-ui.service and firewalla-zeek.service.
With filtering active, add a test domain, query it from a LAN client and check
Recent matches after two capture cycles. Allow it, retry using a fresh DNS
query and remove both test entries. Verify overrides after reboot.
