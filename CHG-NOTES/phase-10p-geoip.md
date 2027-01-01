# Phase 10P — Automatic GeoIP updates

Fresh installs and the bundled installer’s `--geoip` upgrade include the January 2027
[DB-IP Country Lite](https://db-ip.com/db/download/ip-to-country-lite) IPv4 data.
[IP Geolocation by DB-IP](https://db-ip.com) is licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See the
[conversion notes](../standalone/GEOIP-LICENSE.md).

- The timer checks after startup and daily with up to five minutes of jitter.
  Only newer monthly CSV releases download. Requests go directly to DB-IP over HTTPS.
  Addresses and policies stay local. No Encipher, Firewalla cloud or API key is required.
- The updater checks the published CSV checksum, size, country codes and IPv4 coverage.
  It skips unmapped addresses, converts ranges to Firewalla’s geoip-lite format and
  atomically stores a SHA-256 identified file under `/var/lib/firewalla-geoip`.
  Failed downloads leave existing data in place. Corrupt files fall back to the
  previous verified release or the bundled copy.
- Firewalla country labels, CountryCore, the geoip-lite reader and the policy scheduler
  are reused. The next minute’s policy check builds replacement ipsets before switching
  rules. An installation failure retains the previous sets and the next check retries.
  Rule IDs and persistent counters are preserved.
- Geo-Blocking shows the applied month. Five territories (CC, CX, EH, NF, TF) have
  no mapped IPv4 ranges in this release. IPv6 coverage is unchanged.

## Ubuntu verification

```sh
systemctl list-timers firewalla-geoip.timer
sudo systemctl start firewalla-geoip.service
sudo journalctl -u firewalla-geoip.service -n 10 --no-pager
```

After the next policy check, compare **Geo-Blocking → Router status** with the journal.
Live monthly replacement and reboot testing on Ubuntu remain open.
