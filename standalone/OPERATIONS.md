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

The check validates compatibility without applying settings. A live restore can still fail. The archive covers [portable settings](../CHG-NOTES/phase-6t-backup.md#coverage). Recreate VLANs, routing, VPNs and management settings separately. Keep credentials, VPN keys and network configuration in protected off-host storage. Flow history, counters, leases and alarm history are outside the archive.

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
