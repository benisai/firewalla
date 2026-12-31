# Phase 8I — Local DNS records and custom DNS servers

- Added the **Local DNS** dashboard page, authenticated API and serialized
  device helper. Supports device selection, manual A and AAAA records,
  reverse lookups and ordered upstream DNS servers.
- Extracted Firewalla's host file formatter from Host.js and reused its
  domain validation, FireRouter's IPv4 resolver validation and the standalone
  DoH server-file transaction. No Encipher or cloud account is needed.
- Share a generated hosts file across primary, exempt and routed VLAN
  dnsmasq instances. Native and family listeners keep their filtering
  path and refresh caches when the hosts file changes. Managed VLANs now
  follow the same upstream selection as the main LAN, including DoH.
- Store settings in `/etc/firewalla/local-dns.json` separately from signed
  network settings and device policy backups. Rebuild the runtime hosts file
  at startup. Guard against stale edits and roll back failed live updates.
- Added the `--local-dns` upgrade, clean setup files, audit checks and
  regression tests. Older listeners need one reboot before applying edits.
  See the [verification checklist](../standalone/README.md#phase-8i--local-dns-records-and-custom-dns-servers).
