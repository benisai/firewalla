# Phase 7E — Automated software updates and rollback

## Install and operate

Run `sudo bash install-firewalla-ubuntu.sh --updates` once on a managed router. Fresh interactive installations include the updater. Sign back in and open **Settings → Software updates**. The 04:00 local timer checks a local feed daily. Automatic installation starts off. The timer skips missed runs and does not catch up when the router boots.

This release supports compatible worker updates for FireApi, the Openwalla dashboard, FireMain, FireRouter observations, monitoring, speed tests and selected shared modules. See the exact [worker file list](../standalone/updates.py). Use the full installer for other changes such as systemd units, the updater, routing and policy helpers, database migrations, the dependency pin, Node, Zeek binaries, native DNS or Ubuntu packages. A package represents only those listed files from the build. Publish only after verifying that they work with the target's remaining code, configuration and database formats in both directions.

The first installation establishes a baseline. Rollback becomes available after the first successful update that changes worker files. Keep an [encrypted settings backup](../standalone/OPERATIONS.md#recovery-drill) and the previous installer off the router. Rollback restores worker files only.

## Approve one local package

On a trusted build machine use the **new** reviewed installer to create a package with a strictly increasing positive sequence. For example, for the first update run

```bash
bash install-firewalla-ubuntu.sh --make-update 1 release-1.fwu
```

Transfer the package to the router. Get its printed SHA-256 from the trusted build machine through an independent trusted channel. A checksum supplied by an untrusted distributor cannot establish approval. On the router, enter the trusted value when prompted by this shell command.

```bash
read -r -p 'Approved SHA-256: ' approved
sudo bash install-firewalla-ubuntu.sh --queue-update release-1.fwu "$approved"
```

Choose **Install update** in Settings, use `sudo bash install-firewalla-ubuntu.sh --apply-update`, or opt in to the daily installation. Refresh Settings and sign back in after a worker restart.

## Automate with a signed local feed

The feed is a local file. No GitHub polling, Firewalla account, cloud service or public listener is required. Use an existing trusted delivery process to place releases there. Keep the signing key off the router and out of the repository. On a trusted build machine create a dedicated key once in a new private directory.

```bash
umask 077
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out signing.pem
openssl pkey -in signing.pem -pubout -out update-public.pem
bash install-firewalla-ubuntu.sh --make-update 2 release-2.fwu signing.pem
```

Use a higher sequence and a new output name for each later release. Transfer only the public key and signed package. Verify the public key independently before installing it. A trusted signer can supply executable code. On the router install the public key once and publish the file atomically.

```bash
sudo install -o root -g root -m 0644 update-public.pem /etc/firewalla/update-public.pem
feed=/var/lib/firewalla-updates/feed
sudo install -o root -g root -m 0600 release-2.fwu "$feed/latest.tmp"
sudo mv "$feed/latest.tmp" "$feed/latest.fwu"
```

**Check now** verifies and stages a newer signed package. Turn on **Automatic installation** to apply eligible packages during the daily check. An administrator may pause the daily job with `sudo touch /etc/firewalla/.no_upgrade_check`. Removing that marker resumes scheduled checks. The switch controls installation, independently of the pause marker. Removing a trusted public key prevents activation of a signed queued package. A separately SHA-approved package uses that administrator approval instead.

## Failure and recovery

- The helper uses the installer lock, the fixed device-control socket verbs and the existing FireRouter, Redis, FireMain and dashboard health checks. It checks the dependency pin, file allowlist, sequence and JavaScript syntax. The API cannot supply file paths, package bytes, public keys or commands.
- The installer lock and pause flag adapt the original [Firewalla](../scripts/fireupgrade_check.sh) and [FireRouter](../firerouter/scripts/firerouter_upgrade_check.sh) checks. Appliance Git resets, cloud canaries and post-upgrade hooks are excluded.
- Worker source copies and a recovery checkpoint are private under `/var/lib/firewalla-updates/private`. Files are replaced individually. The checkpoint survives interruption and is restored before workers start at boot. Live activation restarts the five application workers, ending dashboard sessions. Routing and firewall units are left running.
- A failed activation attempts automatic recovery and disables unattended installation. A recovered release sequence is consumed. Publish a corrected package with a higher number. For a manual rollback use Settings or `sudo bash install-firewalla-ubuntu.sh --rollback`. Rollback consumes the one previous version, clears the queue and disables automatic installation. A later out-of-band source change can invalidate the rollback.
- Check `systemctl list-timers firewalla-update.timer` and `sudo journalctl -u 'firewalla-update@*' -u firewalla-update-recover.service -n 80 --no-pager`. If recovery is still pending, keep the checkpoint, use a console and investigate the failed unit. With workers stopped for maintenance, the boot recovery unit can restore the saved files. Verify services and LAN behavior before resuming updates.

Tests cover local approvals, signatures and key removal, sequence checks, incompatible pins, tampering, pause and opt-in behavior, restart failure, boot recovery, rollback drift, authenticated controls and mobile layout. Real systemd and power-loss qualification remains pending.
