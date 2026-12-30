# Phase 6W — Local device identification and fingerprinting

On a configured router run `sudo bash install-firewalla-ubuntu.sh --identify`.
The update installs the MAC prefix data from Ubuntu's
[nmap-common package](https://packages.ubuntu.com/resolute/nmap-common),
updates the dashboard and restarts active Zeek capture when its reader changes.
There can be a short gap in flow collection. No active network scan, external
identity lookup or Encipher account is required.

## What changed

- The appliance and standalone code share the longest-keyword matcher from
  `extension/detect/common.js`, HostTool's private MAC test and the client
  voting logic from DeviceIdentificationSensor. The standalone version uses
  a local keyword list in place of downloaded detection assets.
- Firewalla's WlanVendorInfo parser reads the local prefix file once. The
  longest exact prefix wins. The registered network adapter vendor may differ
  from the device brand. Locally administered addresses skip this lookup.
- The reader uses [Zeek DHCP fields](https://docs.zeek.org/en/v8.0.0/scripts/base/protocols/dhcp/main.zeek.html)
  when an assigned address and recognizable client software are available.
  Plain HTTP client hints use the pinned useragent parser and a matching
  connection UID, source IP and MAC. Only current LAN IP and MAC matches
  enter the evidence store. HTTPS is never decrypted.
- The flow database keeps up to 8,192 reduced observations for seven days.
  The identity view uses up to 24 recent observations per source and device.
  Raw user agents and DHCP messages are excluded from the fingerprint store
  and dashboard. Existing local Zeek logs follow their own retention policy.
- Devices shows the evidence and separates conflicting estimates. Saved names
  take precedence. Results never change device approvals, grouping or rules.
  This feature does not link a device across randomized MAC addresses.

## Verification

Automated checks cover vendor prefix selection, private addresses, conflicting
hints, matching LAN ownership, deduplication, expiry, offline devices and the
mobile dialog. Live testing on the Ubuntu router remains pending.

1. Open **Devices** and search for “Pixel” and “GL.iNet”. If the lease names
   are still `Pixel-9a` and `GL-AR300M`, inspect the estimates below each name.
2. Confirm that the Pixel's private address skips MAC vendor lookup. Verify
   the router's assigned prefix with `grep -i '^E4956E' /usr/share/nmap/nmap-mac-prefixes`.
3. Reconnect a client and inspect its identity again after DHCP renewal.
   Encrypted-only clients may have no HTTP evidence. Confirm any custom
   device name and existing access policies remain unchanged.
