# Phase 10N — Geo-Blocking

The Openwalla menu now includes a dedicated page for Phase 6U. The Android
examples informed the switch, searchable picker, removable selections,
status and confirmation dialog. No new rules are enabled by installation.

Use the updated installer with `--regions` on a configured router. Sign back
in and open **Geo-Blocking**. Fresh installs and dashboard updates also ship
the rule editor and its shared batch validator.

- **Firewall · All devices** emits one unscoped destination match per
  location in FIREWALLA_POLICY. This covers new clients without enumerating
  MACs. Firewalla's PolicyCore orders specific device and group rules first.
  Diagnostics identify firewall matches. Global matches leave IPv6 untouched.
  Existing client-specific IPv6 restrictions still apply.
- The page reads the same device and group policies as **Rules**. It submits
  one revision-checked change for one scope and one location type. The policy
  service validates the entire edit before publishing. The 128-rule limit
  is shared across all custom rules.
- Applying enables selected entries, removes omitted ones and preserves
  unrelated rules. Pausing uses the existing bulk disable operation.
- Firewalla's CountryUpdater identifiers, country labels, GeoIP decoder,
  policy priority and iptables set matching are reused through Phase 6U.
  No new lookup service, Encipher, cloud feed or Android code is required.
- The [6U limits](phase-6u-regions.md) still apply. This covers outbound
  IPv4 destinations on forwarded policy paths. The January 2020 snapshot can
  be inaccurate. Status counts reflect configured rules, not live hits.

Automated checks cover selection, cancellation, pausing, shared Rules
visibility, stale revisions, invalid batches and unrelated scopes.
The picker and page were checked at 320px, 390px and 1366px. Live Ubuntu
packet tests are still pending.
