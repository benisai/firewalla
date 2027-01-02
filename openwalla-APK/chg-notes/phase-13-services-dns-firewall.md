# Phase 13 — Services, DNS block list and firewall overview

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Finish the reused Services, DNS and Interfaces panels that still had OpenWrt
assumptions, mapping them to Firewalla diagnostics, AdBlock and snapshot data.

## What changed

### Services screen

- `fetchOpenwallaServices` reads `/v1/system/diagnostics` `services.rows` and
  maps Firewalla service rows into the existing `OpenwallaServiceStatus` cards
  (label formatting, category, running/enabled state, status text with restart
  count).
- `setOpenwallaServiceEnabled` and `runOpenwallaServiceAction` report a clear
  unsupported message on Firewalla instead of trying to execute init scripts.

### DNS screen blocked domains

- Firewalla `fetchDnsHostEntries` now appends manual blocked domains from
  `/v1/adblock` `list ... block` as `127.0.0.1` entries
  (`firewalla-block:<domain>` sections), feeding the existing Blocked Domains
  panel.
- `saveDnsHostEntry` with IP `127.0.0.1` adds/updates the domain through
  `/v1/adblock` `add block` (removing the previous name when edited).
- `deleteDnsHostEntry` removes `firewalla-block:` entries through
  `/v1/adblock` `remove block`.

### Interfaces firewall overview + process screens

- `fetchFirewallOverview` maps snapshot `lan`/`wan` interfaces into existing
  firewall zone cards (lan ACCEPT, wan REJECT/masquerading/mtu-fix).
- `updateFirewallZone` reports unsupported on Firewalla rather than calling
  UCI.
- `fetchTopCpuProcesses` / `fetchTopMemoryProcesses` return an empty list on
  Firewalla so CPU/Memory process screens show their empty state instead of
  running OpenWrt shell commands.

## Tests

Extended `test/firewalla_app_state_test.dart` fixture with AdBlock list/add/
remove handling and tests for:

- DNS blocked-domain list mapping and add/remove actions
- Firewalla services mapping and unsupported control actions
- firewall zone mapping and unsupported zone editing
- empty process lists on Firewalla

## Version

Bumped to `1.0.607+509` and rebuilt:

```bash
./scripts/build_apk_from_copy.sh debug --apk-test
```
