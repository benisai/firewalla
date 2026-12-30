# Phase 6P — Device and group outbound rules

Run `sudo bash install-firewalla-ubuntu.sh --rules` on the confirmed Ubuntu router and sign back in.
The shared installer updates device controls and the scheduler. Interactive setup includes them.
No custom rules are enabled by default. See [Rules](../standalone/DASHBOARD.md#live-outbound-rules).

## Implementation

- Added a live rule table and authenticated editor with revision checks and separate JSON preview.
  Custom rules persist in `/etc/firewalla/custom-rules.json`. The existing policy lock, validation,
  iptables test, replacement and rollback path protects manual and per-device settings.
- Reused Firewalla PolicyCore ordering, group tag prefixes, Iptables Rule and the IPv4 timeout logic
  extracted from DomainBlock. Allow returns to FireRouter connection checks. A device exception
  precedes group restrictions. A pause or quarantine cannot be lifted through this editor.
- Exact names use the router's DNS policy resolver on port 1053, including configured upstream DoH.
  The timer refreshes address mappings every minute. Lookup failures retain previous block addresses
  and suspend hostname allows. Startup uses the last mappings saved with a rule edit for blocks
  until refresh. Unresolved names without cached answers have no effect.
- Limits are 128 rules, 32 enabled hostnames, 16 addresses per hostname and 16,384 expanded matches.
  Oversized answers use the failure path. Matching by IP can affect shared hosting or miss alternate
  CDN addresses. There is no wildcard, URL, HTTPS content or application inspection.
- The installer recognizes the 6N and 6O timers' service files and verifies sample TCP and UDP ranges
  in a disposable Ubuntu network namespace before updating the running device service.

## Verification

Local checks covered packaged tests, a simulated 6O upgrade and two loopback DNS answers compiled
into MAC-scoped TCP rules. Linux packet filtering and restart behavior still need hardware testing.

1. Put a test device in a group and block an unused lab destination or test port for the group.
2. Compare a member and a nonmember, then add a device-specific Allow exception.
3. Check `sudo iptables -nvL FIREWALLA_POLICY` and verify a manual pause still takes priority.
4. Test an exact hostname. Compare the listed IPs with `dig @10.10.0.1 -p 1053 www.example.com A`
   on the router, substituting your gateway. Verify after reboot, then delete the test rules.
