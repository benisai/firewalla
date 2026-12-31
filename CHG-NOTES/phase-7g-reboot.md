# Phase 7G — Clean setup and reboot verification

Automated checks are available. Hardware and client results remain open.
Use Ubuntu Server amd64 with two Ethernet ports, a DHCP uplink, an isolated
LAN and a console. Back up any existing router first. Save the encrypted backup
off-host and record separate network and VPN settings. Keep the exact installer.

## Saved setup

1. Start on fresh Ubuntu with no existing Firewalla state. Run the following
   from the intended management computer over SSH. Verify the default uplink
   and the bridge-mode access point port before approval.

   ```bash
   bash install-firewalla-ubuntu.sh --hardware &&
   sudo bash install-firewalla-ubuntu.sh --interactive "${SSH_CONNECTION:-}"
   ```

2. Save the owner key privately. During the 300-second window, open a second
   SSH session. Connect a client to the AP with cellular data off. Check its
   DHCP address, gateway and DNS, load a site and sign in at the LAN gateway.
   Confirm device and flow visibility. If connectivity fails, reboot from the
   console during the window to revert. Closing SSH alone keeps a healthy trial.
3. Wait for **Setup saved**. Run `sudo bash install-firewalla-ubuntu.sh --audit`.
   If successful, schedule a reboot using `sudo systemctl reboot`. Leave the
   profile, keys and software unchanged for the comparison.
4. Reconnect after services settle. Run

   ```bash
   sudo bash install-firewalla-ubuntu.sh --reboot-check
   ```

   Expect **clean** on a new install. Repeat the SSH, DHCP renewal, DNS,
   internet, dashboard and device checks from real clients. Record Ubuntu
   version, NIC drivers, installer revision, results and any failures. Never
   paste keys or configuration archives into test logs.

## Interrupted setup

Use a separate disposable installation or return a test VM to its fresh
Ubuntu snapshot. During the 300-second window reboot before setup is saved.
After boot run `sudo bash install-firewalla-ubuntu.sh --rollback-check`.
Verify access via the original Ubuntu uplink and a new SSH session. Check
`sudo journalctl -b -u firewalla-recover --no-pager` if recovery fails.
The base services and owner key remain. Rerunning the wizard here counts as
a retry. A normal reboot and forced power loss are separate lab tests.

## What the checks cover

- The installer records a private baseline in `/etc/firewalla/boot-test.json`
  before the trial. It includes the boot ID and fingerprints of the machine,
  installer, persistent Netplan files, owner digest and selected profile.
  A saved or reverted trial moves its checkpoint to a matching receipt.
  A same-boot error cannot satisfy the reboot test.
- The saved path reuses the staged source comparison, FireRouter Netplan
  overlay, Firewalla service and firewall audit, local Redis and Zeek checks,
  service restart counts, dashboard assets and anonymous API checks through
  the LAN gateway. No external test servers, pairing or cloud login.
- The recovery path checks that trial files, forwarding, firewall hooks and
  router NAT are absent, routing, hardening and watchdog are disabled and
  inactive, and the upstream default route and observation API remain.
  Hardening skips startup when recovery removed the network profile.
- Existing compatible systems can run `--reboot-baseline` before a planned
  reboot. This replaces the previous baseline and marks the run **managed**.
  None of the verification commands initiates a reboot. Local checks cannot
  establish physical connectivity or prove an unattended boot without a
  controlled test. Keep the Phase 11 release gates open.
