# Phase 6Z — Policy management and rule diagnostics

Fresh installs include the updated Rules page. Upgrade an existing router with
`sudo bash install-firewalla-ubuntu.sh --policies` and sign back in.

## Changes

- Added custom rule IDs, search, filters and bulk enable, disable and delete. The existing policy worker validates the selected IDs and revision, then applies the batch in one update. Administrator JSON remains read-only in the dashboard.
- Added **Rules → Check a connection**. The checker evaluates a new forwarded TCP or UDP connection against the applied local policy snapshot. It displays the first decision, other matching rules and missing address mappings. It sends no packets or DNS requests.
- Shared the original Firewalla port matcher from `alarm/Policy.js`, PolicyCore priority and disabled checks, compiler target expansion, Active Protect destinations and bundled GeoIP country records. No Encipher or cloud calls.

## Interpreting results

The checker considers quarantine, manual device pauses and scheduled or quota pauses, administrator rules, temporary intrusion rules, Active Protect and custom rules in that order. Device rules precede group rules. Allow wins over block at equal custom scope. Shared destination IPs can cause multiple matches.

The simulation cannot verify kernel state, DNS redirection, other firewall chains, IPv6 or end-to-end reachability. Results reflect the snapshot time. A changed administrator file triggers a mismatch warning until reconciled.

## Verification

Packaged tests cover browser workflows, authentication, rule precedence, timed rules, stale DNS, GeoIP, bulk validation and read-only checks. A simulated 6Y upgrade verified file installation with stubbed services. On Ubuntu, compare the result for a known LAN flow with `sudo iptables -nvL FIREWALLA_POLICY --line-numbers` and the device's observed access.
