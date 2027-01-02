# Phase 6 — Rules, groups/parental schedules and Smart Queue

**Branch:** `deekseekv4.1-Flash-1214`

## Goal

Move the existing Rules, Parental Controls, Scheduler and Smart Queue screens
onto Firewalla `/v1/policy/*` and host schedule endpoints while keeping their
current layouts and interactions.

## What changed

### Rules screen

- `fetchFirewallRules` maps Firewalla `policies.custom.items` into existing
  `OpenwrtFirewallRule` objects (`uid` → section, scope/target/protocol/port,
  block→DROP / allow→ACCEPT, disabled→enabled).
- `setFirewallRuleEnabled` and `deleteFirewallRule` post revision-checked edits
  to `/v1/policy/rules` (single `uid` edit with `value` or `value: null`).
- Dashboard `rulesCount` now counts Firewalla `policies.custom.items` when
  the snapshot doesn't provide a `rules` number.
- `fetchPortForwards` returns an empty list on Firewalla and port-forward
  mutations fail fast with a clear unsupported message instead of calling
  LuCI/UCI.

### Parental Controls (groups)

- `hasParentalControlsSupport` returns true for Firewalla.
- `fetchParentalProfiles` maps `policies.groups.items` to existing
  `ParentalProfile` objects: name, member MACs, paused/blocked state and the
  first schedule window (`start` → block time, `end` → resume time, JS weekday
  numbers mapped to `ScheduleDay`).
- `saveParentalProfile` creates/updates `/v1/policy/groups` entries with
  name, members, blocked flag and a UTC bedtime schedule window built from the
  profile's `TimeSchedule`.
- `deleteParentalProfile` and `setParentalProfilePause` map to group deletion
  and blocked-state edits.
- `fetchParentalActivity` returns an empty list and `clearParentalActivity` /
  `applyParentalProfileDns` succeed without UCI changes on Firewalla (per-profile
  content filter DNS and daily limits remain for the Ad Block/Family phase).

### Scheduler

- `fetchDeviceSchedules` maps `policies.schedules` entries to existing
  `OpenwallaDeviceSchedule` rows using device display names and first window.
- `saveDeviceSchedule` posts `/v1/host/:mac/schedule` with a daily bedtime
  window when enabled, or `null` when disabled.
- `deleteDeviceSchedule` clears schedules with `schedule: null`.
- Schedule activity returns empty, active-schedule lookup returns null, and
  individual pause/resume reports a clear unsupported message (Firewalla
  schedules are managed as windows rather than Openwalla pause records).

### Smart Queue

- `fetchSqmWanInterfaces` returns Firewalla WAN interfaces from the snapshot.
- `fetchSqmQueues` maps `policies.qos` (`enabled`, download/upload Mbps) into
  the existing single `OpenwrtSqmQueue` model (`kbps` = Mbps × 1000).
- `saveSqmQueue` validates positive limits and posts the full revision-checked
  QoS state to `/v1/policy/qos`, preserving existing per-scope rules.

## Tests

- Extended `test/firewalla_app_state_test.dart` HTTP fixture with stateful
  `/v1/policy/rules`, `/v1/policy/groups`, `/v1/policy/qos` and
  `/v1/host/:mac/schedule` handlers plus snapshot `policies` data.
- Added tests for rule mapping/toggle/delete, port-forward unsupported errors,
  Smart Queue read/save/validation, device schedule read/save/delete,
  parental profile mapping/create/pause/delete and Firewalla group payloads.

## Verification

```bash
cd openwalla-APK
flutter analyze
flutter test test/firewalla_app_state_test.dart \
  test/firewalla_models_test.dart \
  test/parental_controls_models_test.dart \
  test/sqm_apply_test.dart
```

## Not done yet

- No existing UI for Firewalla quotas, intrusion/active protect/diagnose, or
  the full custom-rule builder; those remain Phase 6 follow-ups if screens are
  added.
- Firewalla per-profile family/safe-search/Ad Block settings are not mapped to
  Parental Profile content-filter fields yet.
