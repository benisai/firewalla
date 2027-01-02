# Fresh install on a two-port Ubuntu firewall

Use a dedicated **amd64 firewall with at least two independent Ethernet NICs**.
One connects to your internet uplink (WAN). The other serves your private
network (LAN). The setup wizard installs the complete Openwalla firewall
after one approval. No Firewalla account, Encipher pairing or cloud
controller is required.

## 1. Connect the ports

```text
Internet → modem or existing router → WAN  [ Ubuntu firewall ]  LAN → switch or bridged AP → clients
```

| Port | Before setup | After setup |
| --- | --- | --- |
| WAN | DHCPv4 from upstream, single default route | Same uplink, SSH limited to the selected management computer |
| LAN | Spare Ethernet port with no IPv4 or global IPv6 address | Private gateway, DHCP server, DNS and dashboard |

Use a separate switch or an access point in bridge mode with DHCP disabled.
Do not connect the LAN port back to the upstream network. A VM needs two
separate Ethernet adapters on independent networks. Wi-Fi does not count
as the second port.

## 2. Prepare Ubuntu

- Install Ubuntu Server 26.04 LTS amd64 with OpenSSH, systemd-networkd,
  systemd-resolved and Netplan. Use DHCP on the WAN port. Leave LAN unconfigured.
- Suggested hostname `firewalla`, user `pi` with sudo. The installer keeps
  your existing login and hostname. Have Python 3, iproute2, curl, OpenSSL,
  Ubuntu Universe and internet access for packages, binaries and filter lists.
- Use a dedicated host. Forwarding must be off. Leave TCP 80, 8837, 8838
  and DNS ports 1053–1060 free. Keep a monitor and keyboard or KVM available.
- Replacing a router? [Verify a backup](standalone/OPERATIONS.md#current-router)
  and copy it off the machine before reinstalling. Record separate network
  and VPN settings.

## 3. Run one command

SSH to Ubuntu over IPv4 from the computer that will manage it, or use the
console. Paste this entire block into Ubuntu. It downloads the current
master installer and runs its hardware checks and wizard.

```bash
curl -fsSL --retry 5 https://raw.githubusercontent.com/benisai/firewalla/master/install-firewalla-ubuntu.sh -o install-firewalla-ubuntu.sh &&
sudo bash install-firewalla-ubuntu.sh --interactive "${SSH_CONNECTION:-}"
```

Keep this downloaded file for reboot checks. For repeatable installs, replace
`master` with the full commit ID. The downloaded installer also opens the
wizard with no arguments. Explicitly passing the SSH connection as above
lets the wizard find the approved administrator address even when sudo
clears environment variables.

1. Match port names to the displayed MAC addresses. Choose the current
   DHCP uplink for WAN and the isolated port for LAN. Do not assume port
   numbering matches Ubuntu names.
2. SSH supplies the computer address and SSH port. At the console enter
   the management computer's upstream IPv4 address and SSH port (usually
   22). Reserve this address upstream so the SSH rule keeps working.
3. Accept `10.10.0.1` or choose a private LAN IP on a separate subnet.
   The wizard uses a /24, a 24-hour DHCP pool from .100 through .249,
   and your LAN IP for both gateway and DNS. Choose a usable address
   outside the pool.
4. Create and confirm your Openwalla owner password (8–256 characters).
   Input stays hidden. Use a unique password for the dashboard, separate
   from your Ubuntu login. Retries preserve your original login.
5. Review the summary. Enter **c** to customize before installation,
   **n** to cancel or **y** to start. No further feature commands or
   confirmations are required. The installer shows eight progress stages.

## What starts automatically

[Phase 13 controls](CHG-NOTES/phase-13-device-insights.md) are included.
Device alert thresholds and app time limits are configured after login.
Optional Suricata requires a local signature file and a separate resource trial.

| Component | Fresh installation |
| --- | --- |
| Routing and firewall | FireRouter, DHCP, DNS, IPv4 forwarding, NAT, host hardening, IPv6 forwarding protection and boot startup |
| Protection | Normal ad blocking with daily HaGeZi list refresh, DNS redirection, intrusion prevention and Active Protect with the IPsum level 8 list and your own local indicators. |
| Visibility | FireMain, LAN Zeek capture, passive Bonjour and SSDP via tcpdump, flow history, alerts, reporting, diagnostics and ping/DNS checks against 1.1.1.1 every five minutes |
| Management | Local administrator login, LAN dashboard, device controls, scheduler, watchdog, backup tools and daily installation of approved local updates at 04:00 router time |

The wizard can change ad blocking, prevention, IPsum downloads, health checks, family
filtering with SafeSearch, automatic quarantine and the DNS over HTTPS
provider. Ad blocking downloads HaGeZi lists through jsDelivr. Family
filtering also uses external lists. Ordinary DNS uses Ubuntu's resolver
until you select a DoH provider. Software updates require a
[locally approved package or signed feed](CHG-NOTES/phase-7e-updates.md).

All controls install together. Use the dashboard to supply VPN keys and
peers, VLANs, a second WAN, IPv6 prefixes, forwarding rules, bandwidth
limits, schedules and quotas. Speed tests run on demand. The WAN dashboard
stays closed. New clients get DHCP immediately unless you choose quarantine.

## 4. Use the five-minute safety window

After service checks pass, the installer announces a **300-second** countdown.
The terminal shows the gateway, addresses, filtering and protection status.
It checks HTTPS to example.com over WAN and pings up to two current LAN
DHCP clients. These are observations only. A slow AP, no leases, blocked
pings or an ISP outage alone will not roll back the configuration.
Open a second SSH connection. Connect a phone to the LAN Wi-Fi with cellular
data off. Verify its DHCP address, DNS, internet and device flows.

Open the LAN gateway in a browser, e.g. **http://10.10.0.1/**, and sign in
with your Openwalla password. HTTP is unencrypted. For a protected connection or to
approve the first devices under quarantine, run this on the management
computer using the actual Ubuntu user and WAN address.

```bash
ssh -N -L 127.0.0.1:8838:127.0.0.1:8838 pi@10.0.5.252
```

Open http://127.0.0.1:8838/dashboard/ and approve the AP and clients
under **Devices** if necessary.

- **Keep** — Leave the firewall powered on. A healthy trial saves
  automatically. Wait for **Setup saved** and the final summary.
- **Revert** — Reboot during the countdown. Startup restores Ubuntu
  networking and retains the base application and owner credential.
  Closing SSH alone does not cancel. After reconnecting, check
  `sudo journalctl -u firewalla-trial --no-pager` if unsure.

## Retry an interrupted installation

Run the same downloaded installer again with
`sudo bash install-firewalla-ubuntu.sh --interactive "${SSH_CONNECTION:-}"`.
If the network trial is active, let it finish or reboot to revert before retrying.
Review the ports and LAN address and confirm the saved feature choices.
The installer fills missing initial policies and stops on conflicting edits.
It keeps the existing owner credential. To change it, open **Settings → Administrators** and enter your current password or key, then your new password twice. If you lose access, see [owner recovery](standalone/DASHBOARD.md#administrator-access).
Resetting the owner revokes all administrator credentials.

If the Normal ad list is unavailable, setup reports a pending download and the
daily timer retries. Selecting another ad block mode cancels the pending retry.
Fresh installs default to the [IPsum level 8 feed](https://github.com/stamparm/ipsum)
from GitHub. Choose **c** to disable it before setup. It refreshes daily by default. In **Active Protect → Threat subscriptions**, change each list to hourly or daily, pause it, remove it or add another trusted IPv4 feed.
After 72 hours without a successful refresh, the next policy tick removes the
expired addresses. Your local indicators stay in effect. Review possible
false positives under **Active Protect**. The summary flags empty lists.

## 5. Verify startup

After setup saves, run `sudo bash install-firewalla-ubuntu.sh --audit`.
For a planned reboot, wait for services to settle after reconnecting and
run `sudo bash install-firewalla-ubuntu.sh --reboot-check` with the same
installer. Repeat the client test. See [reboot testing](CHG-NOTES/phase-7g-reboot.md)
for the separate rollback drill.

The fresh wizard is for a new router. For an existing deployment use the
[upgrade guide](standalone/OPERATIONS.md). For an observation-only lab
without routing, explicitly pass `--observe`.
