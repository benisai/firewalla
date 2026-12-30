# Phase 6U — Regional and country blocking

Run `sudo bash install-firewalla-ubuntu.sh --regions` on the configured router.
Sign back in and open **Rules → New rule**. Choose a device or group, then
**Country or territory** or **Region**. No geographic blocks are enabled by default.

## Scope and data

- The bundled Firewalla IPv4 table contains 324,766 ranges for 250 countries
  and territories. The seven region presets are local groupings. The editor
  lists the members of each preset.
- The repository snapshot dates to January 2020. It is pinned by SHA-256
  and has no automatic updates. Network allocations may have changed.
  A VPN or CDN can hide a service's location. Unmapped traffic is unaffected.
- Rules cover LAN-to-WAN IPv4 destinations on all ports. Router traffic and
  inbound access are outside their scope. IPv6 forwarding remains subject
  to the separate hardening rules. Existing pauses and manual policies take
  precedence. Device rules outrank group rules and same-level allows win.

## Implementation

The standalone compiler shares CountryUpdater's identifier logic, the original
GeoIP reader's country decoding, Firewalla's English labels, policy ordering
and iptables set matcher. It reads the repository data locally without
Encipher, cloud subscriptions or an external lookup. Rules use the existing
group, device, schedule, and backup paths.

The installer adds ipset and exercises geographic matching in a disposable
network namespace. One [hash:net set](https://ipset.netfilter.org/ipset.man.html)
per active target is built under a temporary name before publishing. The previous
sets survive failed replacements. Cleanup is restricted to owned sets.

## Verification

The automated suite covers every bundled range, region membership, malformed
inputs, disabled rules, device exceptions, shared sets, failed replacements
and browser editing. The simulated upgrade checked installation of the data
and shared modules. Live Ubuntu checks remain pending.

1. Choose a non-management LAN client and an IPv4 destination that normally
   responds. Use the same IP throughout the test.
2. Add a block for its country. Use `sudo ipset list -name` and
   `sudo ipset test SET_NAME DESTINATION_IP` to verify the mapping.
3. Open a new connection on the client. Check the matching DROP counter with
   `sudo iptables -nvL FIREWALLA_POLICY`. Verify a client outside the selected
   scope can still connect.
4. Check a group after a membership change and reboot. Disable the rule and
   confirm the connection works again.
