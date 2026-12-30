# Phase 6R — Smart Queue

Run `sudo bash install-firewalla-ubuntu.sh --qos` on a confirmed Ubuntu router. The installer
uses iproute2 and nftables, tests the kernel on dummy interfaces in a new network namespace,
then updates device controls and the dashboard. A failed explicit QoS test stops the upgrade
before live queue changes. Interactive setup includes the controls and warns if the optional
kernel check fails. Default operation leaves shaping off.

## Implementation

- Shared the original control/QoS.js class arguments, priorities, bandwidth calculations and
  upload mark mask via net2/QoSCore.js. Standalone uses Linux HTB and FQ-CoDel on the two
  physical egress interfaces. It needs no appliance IFBs, Encipher or Firewalla Cloud.
- The IPv4 forward hook marks upload traffic by LAN MAC before source NAT. The WAN
  classifier uses Firewalla's 0x3f800000 mask. The LAN classifier matches the WAN input
  interface and destination MAC. Router-originated and same-LAN traffic are outside these
  classes. Keep the reserved bits available to Smart Queue.
- The authenticated editor accepts up to 64 device or group policies. Dedicated devices take
  priority over groups. The first matching group shares one class across remaining members.
  Membership changes recalculate classes. See [dashboard instructions](../standalone/DASHBOARD.md#smart-queue).
- Settings persist in /etc/firewalla/qos.json and restore at network startup. The runtime
  ownership record tracks fa10: and fa20: and the ip firewalla_qos table. Existing custom
  queues and conflicting tables are rejected. Updates briefly rebuild the queues. A failed
  change attempts to restore the previous configuration. A boot-time shaping failure logs
  an error and keeps protected routing available.

## Verification

160 packaged tests passed on macOS, including the mobile editor, group changes and simulated
failures. The 6Q upgrade simulation stubbed Linux commands. Live Ubuntu checks are pending.

1. Confirm the kernel check passes. Record the line speeds, then enable Smart Queue.
2. Limit a test phone below its measured speed. Check both upload and download with cellular off.
3. Inspect `sudo tc -s class show dev enp4s0` for uploads and `sudo tc -s class show dev enp5s0`
   for downloads, substituting the actual WAN and LAN device names.
4. Run two group members concurrently. Check aggregate throughput, a device override and
   latency under load. Verify settings after reboot, then turn shaping off and check removal.

Linux references include the [HTB manual](https://man7.org/linux/man-pages/man8/tc-htb.8.html),
[flower classifier](https://man7.org/linux/man-pages/man8/tc-flower.8.html) and
[fw classifier](https://man7.org/linux/man-pages/man8/tc-fw.8.html).
