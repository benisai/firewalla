# Openwalla operations guide

This is a release candidate workflow for a dedicated two-port Ubuntu router. For supported versions, port selection and the 300-second safeguard, follow [interactive setup](README.md#interactive-two-port-installation). Keep the exact installer and its commit ID with each deployment. The dashboard works locally without Encipher. Installation still downloads packages and optional features can contact external providers.

## Current router

Keep console access available. From the Ubuntu host run the matching installer.

```bash
bash install-firewalla-ubuntu.sh --hardware
sudo bash install-firewalla-ubuntu.sh --backup home.fwb
sudo bash install-firewalla-ubuntu.sh --verify-backup home.fwb
```

Use a new backup filename each time. Copy the file off the router and store the passphrase separately. Keep the previous installer. On an existing Phase 10A or newer router, update FireApi and the dashboard with the new installer.

```bash
sudo bash install-firewalla-ubuntu.sh --operations
bash install-firewalla-ubuntu.sh --check-dashboard
```

Sign back in. **Settings → Router maintenance** contains the offline guide. **Diagnostics** shows local observations and service transitions. **Network Map** uses logical interface membership. Check devices, traffic, app usage and security events against known client activity. See [dashboard instructions](DASHBOARD.md).

The dashboard upgrade leaves other installed scripts unchanged. A full candidate check can therefore report version differences on a partially upgraded router. Qualify a clean install in a lab. Avoid overwriting a working router to clear a mismatch.

## Clean setup and reboot

Use the [7G lab procedure](../CHG-NOTES/phase-7g-reboot.md) before restoring
settings or applying updates. A new interactive setup records its baseline
automatically. After a planned reboot run `sudo bash install-firewalla-ubuntu.sh --reboot-check`.
On an existing compatible installation only, use `--reboot-baseline` before a
planned reboot to replace the previous baseline. This qualifies as a managed
router test. It cannot establish a clean installation.

## Scheduled worker updates

Use [Phase 7E](../CHG-NOTES/phase-7e-updates.md) to install the local updater, approve packages, configure a signed feed and restore a previous worker release. Keep the full installer for runtime and infrastructure changes. Always verify older workers against current data before approving a package.

## Recovery drill

1. Prepare a spare host or isolated VM. Disconnect it from production LAN clients to avoid competing DHCP servers. Keep access to its console.
2. Reinstall using the saved installer. Match the source gateway and subnet and finish the safeguard. Keep the destination administrator key. Match Ad Block, native family DNS and DoH capabilities.
3. Copy the encrypted backup to a private writable directory. Run the two checks below. Review the affected sections and verify that the selected file is the intended restore point.

```bash
sudo bash install-firewalla-ubuntu.sh --verify-backup home.fwb
sudo bash install-firewalla-ubuntu.sh --recovery-check home.fwb
```

4. During a maintenance window, pause edits. Run `sudo bash install-firewalla-ubuntu.sh --restore home.fwb`. Type `RESTORE` only when ready to replace supported settings. The installer creates and reads back an encrypted recovery copy before applying changes. Keep its printed path.
5. Verify SSH from the management host, client DHCP, DNS, internet, a blocked device, groups, schedules, filtering and monitoring. Run `sudo bash install-firewalla-ubuntu.sh --audit`. Reboot the lab router and repeat. Rehearse reversing the change with the recovery copy and the same passphrase. Record elapsed time and results.
6. After an interrupted restore, use the console to inspect services. Verify the recovery file before attempting rollback. If the installation is unusable, rebuild the replacement and repeat the drill.

The check validates compatibility without applying settings. A live restore can still fail. The archive covers [portable settings](../CHG-NOTES/phase-6t-backup.md#coverage). For version 2 archives use the separate network procedure below. Version 1 requires manual network recovery. Keep credentials, VPN keys and network configuration in protected off-host storage. Flow history, counters, leases and alarm history are outside the archive.

## Replacement router network recovery

1. Keep clients disconnected and pause dashboard edits. Use a clean Phase 16 replacement with the same LAN subnet and gateway, confirmed hardening and console access. Keep the original router intact. Use the same installer revision throughout. Treat the archive as sensitive even though it is encrypted.
2. Verify the backup and run `sudo bash install-firewalla-ubuntu.sh --network-preview home.fwb`. WAN and LAN map by role. Append `oldSpare=newSpare,oldBackup=newBackup` to each network command when physical names change. Review addresses, routes, VLAN access grants, DNS, service selections and mappings. The preview shows planned edits. Hardware and controller validation also run during application.
3. Run `sudo bash install-firewalla-ubuntu.sh --restore-network home.fwb` and type `RESTORE-NETWORK`. Reboot if IPv6 layout changed. The tool adds VLANs, access rules, standby, addressing, DNS, disabled NAT entries and IPv6 layout only to empty sections. Check host-specific IPv6 rules against the new prefixes and recreate them manually. Review NAT before enabling any exposure.
4. Run the standard policy restore above after network creation. Keep clients isolated until group policies, VPN protection and credentials are restored. Do not reuse the old dashboard login database, WAN web access flag, SSH host keys or management approval.
5. Recover secrets separately. Reissue the ISP login using `--pppoe-credentials`. Recreate main WireGuard and OpenVPN roles using the VPN installation instructions. Install each provider profile from protected storage under /etc/firewalla/vpnN.conf as root with mode 0600. Keep keys outside the backup and logs. RADIUS will provision fresh credentials on a clean host. Update the trusted AP with those credentials before use. Re-enroll TLS for the replacement gateway if needed.
6. Run `sudo bash install-firewalla-ubuntu.sh --restore-services home.fwb` and type `RESTORE-SERVICES`. Recheck external probe consent. Re-enable NTP redirection only after sync. Run --security, --audit and the reboot checks. Record hardware, route and DNS evidence, restored versus omitted settings and elapsed time in the 11D drill.
7. Each stage reverses completed controller edits on a caught failure. A power cut or failed reversal requires console inspection. If the result is uncertain, keep the replacement disconnected and rebuild it. The normal policy recovery copy does not roll back network stages.

## Upstream review

Maintain separate trusted local Git checkouts for Firewalla and FireRouter. Record the exact last reviewed upstream commits and proposed tips for each in change notes. For the first review establish the source revisions from import history or a manual comparison. An arbitrary fork commit is not a verified upstream baseline.

From the development machine, with these variables set to local paths and reviewed revisions, run

```bash
bash install-firewalla-ubuntu.sh --upstream-review firewalla "$FW_REPO" "$FW_BASE" "$FW_TIP"
bash install-firewalla-ubuntu.sh --upstream-review firerouter "$FR_REPO" "$FR_BASE" "$FR_TIP"
```

The command uses local Git objects and requires an ancestral base. It lists changed files that match the staged installer, mapping FireRouter to the vendored directory. It does not fetch, merge or push. Review the full upstream diff separately for new dependencies, renames, removals, licensing and changes outside packaged paths.

Work on a review branch. Port selected changes with source commit references. Preserve the standalone entry points, local authentication, installer safeguards, pinned Gold dependency bundle, Node 24 and disabled native add-ons. Review new imports and outbound connections before staging. Exclude Encipher and cloud initialization. Rebuild the installer using `bash standalone/install-ubuntu.sh --bundle`, test the generated file in `.standalone/`, and update the root installer and change notes. Keep the previous release pinned for rollback. Advance the reviewed base only after testing and review.

## Release decision

Use a fresh candidate installation. Run `sudo bash install-firewalla-ubuntu.sh --release-check` after the safeguard. This checks hardware prerequisites, installed script and unit sources against the candidate, the dependency pin, dashboard files, login protection and the existing installed audit. It does not certify hardware, extend the safeguard, run a restore or publish a release.

Run a full day of monitoring in a persistent terminal under representative load.

```bash
bash install-firewalla-ubuntu.sh --soak 1440 > "soak-$(date +%s).log"
```

Expect exit zero, 1,441 samples and no failures. Any interruption requires a new continuous run. Compare client latency, throughput and resource use at start and end. Brief disruptions between samples can be missed.

Keep a private test record with the candidate SHA, installer checksum, OS, kernel, NICs, test duration, service changes, connectivity results and recovery outcome. Do not publish keys or client identifiers. Review the [release checklist](README.md#phase-11-release-checklist) and deferred tests before tagging. Any unresolved gate keeps the build in candidate status. After approval, tag only the tested commit, publish its installer checksum, limitations and rollback instructions, then repeat download and staging verification.
