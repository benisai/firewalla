# Phase 6N — Scheduled internet and bedtime

Run `sudo bash install-firewalla-ubuntu.sh --schedules` on the confirmed Ubuntu router.
This uses the device controls upgrade, restarts the dashboard and enables
`firewalla-schedule.timer`. Interactive setup includes the same step. No schedules are preconfigured.

## Changes

- Devices supports up to eight weekly windows per MAC for up to 512 scheduled devices.
  A saved device can be edited offline. Active pauses appear in the Internet blocked filter.
- The authenticated schedule endpoint and privileged helper validate time zones, day sets,
  modes and minute boundaries. The helper writes `/etc/firewalla/device-schedules.json` under
  the existing policy lock. Manual rules and manual block lists remain separate.
- Shared the original Firewalla scheduler's remaining-duration calculation. The appliance retains
  its startup margin. Standalone evaluates local wall time without that margin, including
  repeated hours and overnight windows. No Encipher, cloud account or browser timer is involved.
- Firewalla PolicyCore and Iptables Rule compile the effective MAC blocks before manual exceptions.
  The router applies them on startup and whenever schedules change. The systemd timer checks
  every minute and after clock changes, skipping firewall writes when the result is unchanged.
  Keep Ubuntu time synchronized and reload manual policy file changes before relying on the timer.

## Verification

The packaged suite and simulated 6M upgrade passed. Live systemd timing and packet forwarding
still need verification on the mini PC.

1. Check `timedatectl` and `systemctl is-active firewalla-schedule.timer`.
2. In Devices choose the Pixel and set a short bedtime starting two minutes from now.
   Use Wi-Fi with mobile data off. Verify internet stops and resumes while another client stays online.
3. Check `sudo iptables -nvL FIREWALLA_POLICY` and `sudo journalctl -u firewalla-schedule -n 20`.
4. Test a restart during a longer bedtime. Check a separate manual pause survives bedtime ending.
   Remove test windows and save. Stopping the timer alone does not clear an active block.

See [dashboard instructions](../standalone/DASHBOARD.md#device-schedules).
