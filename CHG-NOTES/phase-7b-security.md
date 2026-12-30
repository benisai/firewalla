# Phase 7B — Firewall and dependency audit

## Existing routers

Run `sudo bash install-firewalla-ubuntu.sh --security` with the new installer on a
confirmed full router. This local check leaves routing, systemd units, the admin
key and WAN preferences unchanged. Use `--audit` for the additional Phase 7A
service, DNS, telemetry and authentication checks. Neither command downloads
packages or contacts Firewalla Cloud. No Encipher component was added.

The check reuses the original Rule builder, confirmed hardening plan, FireRouter
forwarding and NAT arguments, DNS policy hooks and web listener rules. It checks
the first INPUT and FORWARD jumps, guard membership and counts, final drops,
policy before forwarding, IPv6 transit denial, SSH scope, and LAN and optional
WAN HTTP exceptions. It checks TCP bindings for Redis, FireRouter, FireApi and
HTTP, Redis protected mode, the root-only admin digest and five workers' Node
executable, user IDs, effective capabilities and no-new-privileges state.

Plain HTTP remains unencrypted. Disable WAN dashboard access after testing.
Its saved opt-in permits any source that can reach the private WAN interface.
Rotate any administrator key previously shared in chat or logs.

## Clean installs

The installer checks the Gold pin, dependency path, ownership, permissions and
SHA-256 fingerprint of 8,337 entries before loading dependencies. The fingerprint
covers relative paths, file bytes and symlink targets. A new upstream revision
requires a fresh review and fingerprint. The five worker units clear inherited
Node settings and restrict namespaces, kernel modules and logs, personality
changes, set-ID file creation and realtime scheduling. These unit changes apply
on fresh installs. The live checks run at both ends of the 300-second safeguard.

## Legacy risk retained for compatibility

Node.js 24 runs with `--no-addons`. The original `fnm.node8.x86_64` revision
`17fb6b5903d32dec3a04b3ac0f8119ec52596c30` includes four native add-ons.
Direct dependencies remain express 4.17.1, redis 2.8.0, ip 1.1.5, ip-address
5.9.4, lodash 4.17.15, uuid 2.0.3, validator 9.4.1 and useragent 2.3.0.

The Phase 7B npm advisory snapshot covered 555 package installations. npm flagged
61 package names, including all eight direct dependencies. It reported 11 critical,
29 high, 17 moderate and 4 low. These findings remain open. Integrity verification
does not patch packages or establish whether affected code runs in this profile.

Maintainers can run `node --no-addons standalone/advisories.js` from a checkout
with the pinned bundle. This separate online command submits public dependency
metadata to npm using a temporary inventory of installed paths and versions.
It omits dependency edges and cannot infer all transitive effects. It exits 1
when findings remain. Review results after upstream changes. The script is
excluded from the Ubuntu payload.

## Verification and limits

The isolated installer suite passed 200 tests on macOS with Node 24, local Redis
and browser checks. The fingerprint matched a separate Git archive of the pin.
Firewall tests used simulated kernel output. Ubuntu installation, live kernel
rules, service sandboxing and reboot checks remain pending. This baseline does
not assess every device policy, host service, kernel or third-party binary.
