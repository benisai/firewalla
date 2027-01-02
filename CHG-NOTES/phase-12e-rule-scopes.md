# Phase 12E — Custom rule scopes and timing

Open **Rules → New rule → Applies to**. Choose all routed clients, the main LAN,
a routed VLAN, a group or a device. Set optional weekly hours and expiration
under **Schedule and expiration**. Existing rules keep their scope and hours.
Use **Check a connection** with the client’s network to see precedence.

- Reused Firewalla PolicyCore priority, ScheduleCore windows and FireRouter LAN
  and VLAN plans locally. No Encipher or cloud account is required.
- The IPv4 and IPv6 compilers share the applied schedule and network snapshot.
  Network Geo-Blocking applies to forwarded destinations on inbound traffic.
  It does not open WAN services. Missing networks stay inactive.
- Rules remain visible after expiration. The minute timer applies transitions.
  If it stops, the last applied rules remain until reconciliation succeeds.

## Upgrade

On a confirmed router, use the updated bundled installer to update the worker
and dashboard together. Sign back in after the API restart.

```sh
sudo bash install-firewalla-ubuntu.sh --rules
systemctl is-active firewalla-schedule.timer
```

## Verification

- [x] Standalone suite passed 354 tests with four optional skips. Chrome
  exercised scheduled VLAN rule creation, expiration and scope editing.
- [ ] On Ubuntu, compare two networks across an overnight window and expiration,
  test forwarded IPv4 and IPv6, verify replies and repeat after reboot.

See [dashboard instructions](../standalone/DASHBOARD.md) and
[policy fields](../standalone/POLICIES.md#custom-rule-scope-and-timing).
