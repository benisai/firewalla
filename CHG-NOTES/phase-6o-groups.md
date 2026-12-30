# Phase 6O — Device groups and shared policies

Upgrade a confirmed Ubuntu router with `sudo bash install-firewalla-ubuntu.sh --groups`.
Sign back in and open Groups. Interactive setup includes the same component. The device
installer now identifies its existing Ad Block service check explicitly. It restarts and
probes that service when installed. It does not change filter settings.

## Implementation

- Extracted tag record creation and lookup from Firewalla TagManager. The standalone path
  skips the appliance cloud, event bus and controller. Group edits use the authenticated
  local API, privileged device socket, policy lock and a revision check.
- Shared internet pauses, weekly access windows and bedtime reuse ScheduleCore, PolicyCore
  and Firewalla MAC rules. Denials combine across groups, individual rules and quarantine.
  Removing a member removes only that group's restrictions. DNS and quarantine settings
  remain independent. Membership follows MAC addresses.
- Root-owned `/etc/firewalla/device-groups.json` stores up to 64 groups with 256 members each.
  Scheduled and grouped devices share a limit of 512 distinct MACs. Existing device schedules
  stay in their original file. The minute timer also runs when only group policies exist.
- The installer recognizes the exact 6N scheduler service and backs it up for rollback.
  The root README now tracks the roadmap through Phase 11.

## Verification

The packaged suite passed 145 tests. The simulated upgrade verified the scheduler migration,
shared code and dashboard. Live Ubuntu packet filtering and reboot remain to be checked.

1. Put the Pixel in a test group while leaving another client outside it. Disable mobile data.
2. Pause the group, check `sudo iptables -nvL FIREWALLA_POLICY` and verify the other client stays online.
3. Resume, add a short bedtime and verify both time boundaries without a device schedule.
4. Add an individual block, remove the group and confirm the block remains. Clear the test block.
5. Reboot with a saved group and confirm its membership and schedule return.
