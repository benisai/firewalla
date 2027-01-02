# Local dashboard

Fresh interactive installs include the controls through 6Z, native DNS statistics,
DNS Logs and DoH support. Individual installer flags in this guide describe
upgrades to earlier installations. Run `sudo bash install-firewalla-ubuntu.sh --audit`
to check the installed router profile.

## Administrator access

Use `sudo bash install-firewalla-ubuntu.sh --admins` to upgrade. Sign in with
your chosen Openwalla password or original owner key. Under **Settings → Administrators**, add a name,
confirm with your owner password or key and save the generated key within two minutes.
Share it privately. Each administrator signs in with their own key alone.
They have full router controls. Only the owner can issue, replace or remove keys.
Sign out ends active sessions and keeps the key valid. Replace key or Remove
invalidates both the prior key and its sessions.

On a configured router, open **Settings → Administrators → Change owner password**.
Enter your current password or original owner key. Type a different password
(8–256 characters) twice. Select **Change password** and sign in again.
This ends every owner session and keeps named administrator keys and sessions.
Use an SSH tunnel or a trusted network because HTTP is unencrypted.

Use `sudo bash install-firewalla-ubuntu.sh --reset-owner` from a trusted
interactive terminal to recover a lost owner login.
Enter RESET, then enter the new password twice. This revokes **all** named
accounts and sessions. Existing routers must first upgrade with --admins.
See [the recovery notes](../CHG-NOTES/phase-7f-administrators.md).

## LAN access

The interactive router installer includes LAN HTTP access. To add it to an
existing, confirmed two-port router with hardening active, run
`sudo bash install-firewalla-ubuntu.sh --lan-web`. The installer checks for
port conflicts, derives the LAN address from the active profile and prints the URL.

Connect to the downstream LAN or bridged access point, then open
`http://10.10.0.1/` (substitute your LAN gateway). Use your password or administrator key.
HTTP on port 80 carries credentials and session cookies in cleartext. Use it
only on a trusted LAN. Do not forward port 80 on an upstream router.

The separate firewalla-lan-web service adds a rule for the LAN interface,
source network and gateway. Stopping it removes that rule. To return to
loopback access only, run `sudo systemctl disable --now firewalla-lan-web`.
After a gateway change, rerun --lan-web with the newly confirmed router profile.

FireApi itself still listens on **http://127.0.0.1:8838/dashboard/**. The
encrypted SSH tunnel remains available from the approved management address
with `ssh -N -L 127.0.0.1:8838:127.0.0.1:8838 user@router`.

## From a checkout

After fetching dependencies, run these commands from the Firewalla root.

```sh
node standalone/admin.js
bash standalone/start.sh api
```

Save the generated key in a password manager. Only its SHA-256 digest is
written to the ignored .standalone/admin.sha256 file. Generation refuses to
overwrite an existing credential. To rotate, generate a new file at a different
path, replace the old digest and restart FireApi. Restarting invalidates sessions.

## Ubuntu systemd

The [Ubuntu installer](README.md#single-file-ubuntu-installation) handles this automatically. For manual staging only, run on Ubuntu. The credential
generator displays a new key once. Skip generation if already provisioned.

```sh
cd /opt/firewalla
sudo install -d -m 0755 /etc/firewalla /etc/systemd/system/firewalla@api.service.d
sudo node standalone/admin.js /etc/firewalla/admin.sha256
sudo install -m 0644 standalone/firewalla-api.conf /etc/systemd/system/firewalla@api.service.d/credentials.conf
sudo systemctl daemon-reload
sudo systemctl enable --now firewalla@api.service
```

The dashboard polls every 15 seconds. A missing or expired snapshot displays
a waiting message. Observation-only mode has no assigned LAN or live rule count.
[Router mode](NETWORK.md) supplies devices and link counters. Renaming a device
updates the MAC record and keeps the local Redis alias in firewalla:standalone:names
for compatibility. Clearing it restores the discovered name.

Devices also shows remembered LAN clients with activity in the past seven days,
drawn from the 512 most recent index entries. An offline card has no current IP.
Only live observations can enter the initial approval list when automatic quarantine
is enabled. An existing approval or block can still be managed while offline.

The Devices page follows the Openwalla Android app layout inside the local
web dashboard's centered column and side margins. The top bar has back, sort
and refresh icons. Below it are a search field (**Search by name, IP, or MAC**),
three clickable summary cards and a device card list with a circular Wi-Fi
icon, status dot, hostname, IP address and chevron. The sort icon selects
Hostname, IP, Status or Usage ordering. Usage uses the latest 24 hourly
buckets from local traffic history. Use the filters below the cards to manage
approvals, pending devices and quarantines, including saved offline MACs.
Expand **Automatic quarantine** to change the policy for new devices.

The summary cards filter the list:

- **Online** (default) shows active devices that are not blocked or quarantined.
- **Blocked** shows internet-blocked and quarantined devices using light-red
  rows.
- **Offline** shows devices that are not online and are not blocked or
  quarantined.

Selecting a device opens the **Device Details** dialog styled like the Android
device screen: 24-hour download/upload totals, a **Flows** card showing the connection
count for that device (tap to open its flows), an IP card with copy action, and
a MAC address section. Under the MAC section are Android-style shortcut icons
for **Ad Block**, **VPN** and **Schedules**. The VPN shortcut opens a
**Device VPN** dialog. Choose **Inherit** for group and default preferences,
**Off** for WAN or **Active VPN** for the current tunnel. **Others...** opens
WireGuard and OpenVPN settings. The shortcut changes only this device's route.
Check the kill switch before assigning devices to an inactive tunnel. Main
action buttons and a Done button follow, then additional context-sensitive
actions and a collapsible **More information** section for interface, vendor,
type, last-seen, groups, schedule, identity and evidence. Blocked devices show
**Unblock internet** in the main action row; quarantined devices show
**Release quarantine** there. The pencil beside the device name is the rename
action. Only actions supported by the device state are shown.

Drafts are browser-local. A downloaded draft is the complete
array you edited, **not a merge with current rules**. Review it against the
existing file before using the [Ubuntu policy procedure](POLICIES.md).

With [device controls enabled](POLICIES.md#phase-5b), **Block internet** immediately
blocks outbound forwarding for that MAC. **Unblock internet** clears the dashboard
block. **Quarantine** also blocks router services for the selected MAC.
**Release quarantine** removes only quarantine. Use the Blocked card to find and
release blocked or quarantined devices. Direct traffic between peers on the
same bridge may continue. Open a device card for the device detail shortcuts
and actions, or use the Rules page draft tools directly.

## Authentication and API

Each account has at most eight in-memory sessions, a 30-minute
idle timeout and an eight-hour session maximum. Background reads do not renew
sessions. Five failed logins throttle sign-in for up to a minute. All POSTs
require JSON and the X-Firewalla header set to 1. Use the session cookie returned
by POST /v1/session with a JSON key field. POST /v1/session/logout ends it.

| Authenticated request | Result |
|---|---|
| GET /v1/security-events | Authenticated timeline with hours, kind, priority, q and before filters |
| GET /v1/app-usage/:hours/:device | Use 1, 24, 168 or 720 hours and all or an active or saved MAC address |
| GET /v1/traffic/:hours/:kind/:name | Use 1, 24, 168 or 720 hours with interface/name or device/MAC |
| GET /v1/system/diagnostics | Read-only host metrics, service states, FireRouter links and recent system events |
| GET /v1/system/resources | CPU busy time between readings, memory and load averages |
| POST /v1/system/reboot | Requires an authenticated administrator, explicit confirmation and a confirmed router outside setup |
| GET /dashboard/json/stats.json | Snapshot, device names and activity |
| GET /v1/host/all | Local hosts |
| GET /v1/system/status | Interfaces, byte counters, rule counts and errors |
| POST /v1/host/:mac/name | Save the name field for a discovered MAC |
| POST /v1/policy/new-devices | Toggle automatic quarantine with enabled and a reviewed known LAN MAC list |
| POST /v1/host/:mac/approve | Approve a pending MAC with approve set to true |
| POST /v1/host/:mac/revoke | Move a saved approval to pending quarantine with revoke set to true |
| POST /v1/host/:mac/quarantine | Set quarantined to true or false. Release also works for saved offline devices. |
| POST /v1/policy/qos | Save line rates, priority and device or group caps with a revision check |
| POST /v1/policy/rules | Edit or delete one validated live outbound rule by revision and UID |
| POST /v1/policy/groups | Create or update a group by revision and UID. A null value deletes the group. |
| POST /v1/host/:mac/schedule | Replace weekly hours with a schedule object or clear with null |
| POST /v1/host/:mac/internet | Set blocked to true or false with device controls enabled |
| POST /v1/policy/preview | Validate a policy array and return the proposed rules |

The local adapter skips the original dashboard's cloud latency, Wi-Fi station
and VIP queries. No Encipher routes, external scripts or privileged network
commands are exposed by this API.

## Geo-Blocking

Open **Geo-Blocking** from the Dashboard menu. Under **Apply to**, choose
**Firewall · All devices**, the main LAN, a routed VLAN, a device or a group. Choose **Outbound**,
**Inbound** or **Both directions**, then **Country or
territory** or **Region**. Turn protection
on, choose entries by name or code, then select **Done → Apply changes**.
Review the scope and list before confirming.

Applying replaces only the selected list. It enables all selected entries,
including paused ones. Clear the selection and apply to remove the list.
To keep entries for later, switch protection off and apply. Check **Rules**
for individual exceptions, group policies and connection diagnostics.

Each direction has an independent list. Selecting a different direction opens
that list. To convert an existing rule, use **Rules → Edit → Direction**.
Existing rules default to outbound. Changing a rule’s direction starts a fresh
counter. A **Both directions** badge combines packets from both paths.

- **Outbound** matches IPv4 and routed IPv6 destinations for forwarded traffic, including
  routed VLANs. Device and group exceptions take priority over global rules.
  The router’s own requests stay outside this filter.
- **Inbound** matches the source of new WAN IPv4 connections, including port
  forwards. Firewall scope covers the router and all forwarded destinations.
  Network scope covers forwarded traffic to that LAN or VLAN only.
  Device and group scopes cover only reserved addresses on the matching LAN
  or VLAN. Under **Addressing**, reserve an IP and confirm the device uses it.
  Check for missing reservations in **Geo-Blocking**.
- **Both directions** combines these checks. Existing sessions and replies
  to outbound connections continue. The approved administrator’s SSH and
  dashboard traffic to the router still passes through the normal host firewall.
  WAN dashboard access must already be enabled. Keep LAN access available
  when managing the firewall from another WAN address.

With **IPv6** routing active, firewall-wide inbound lists also match new
primary WAN IPv6 sources before host and forwarded service exceptions.
Network lists match forwarded IPv6 traffic to the selected interface only.
Device and group inbound rules remain IPv4-only because DHCPv4 reservations
do not identify IPv6 privacy addresses. Choosing **Both directions** for
a device or group adds outbound IPv6 coverage only. Use **Rules → Check
a connection** to preview an IPv6 destination or a firewall-wide source.

Router status shows the active [DB-IP Country Lite](https://db-ip.com/db/download/ip-to-country-lite)
release, enabled rules and live packet badges. The firewall checks daily for monthly updates.
It keeps the last verified data if the download fails. A country marked **No IPv4 ranges**
can still have IPv6 allocations. See [update checks](../CHG-NOTES/phase-10p-geoip.md).

## Blocked Traffic

Open **Overview → Blocked Traffic**, or open a block rule’s packet badge and
choose **View blocked traffic**. Filter by device, direction and time. Search
for an IP address, MAC, port, protocol, interface or rule such as `#12`.
Expand a row for both endpoints, interfaces and available rule details.

Inbound means traffic arriving on a configured WAN, including packets to the
router itself. Outbound means traffic leaving through a WAN. The other filters
cover local traffic to the router and other forwarding paths. Device filters
use the observed source MAC, when available. A WAN gateway MAC cannot identify
a remote device.

The collector reads the local kernel journal each minute. **Rule totals** links
to the separate packet counters. Repeated packets can produce several samples,
and rate limits can omit packets. A stale timestamp or partial coverage warning
indicates a collection problem. See [capture limits and checks](../CHG-NOTES/phase-12a-blocked-traffic.md).

## Rule statistics

On **Rules** or **Geo-Blocking**, select a packet badge to see matched
bytes, the last time the collector saw an increase, and the latest available
IPv4 sample. The sample includes the endpoints, protocol and available ports.
It can be older than the last observed hit. The collector checks counters
about once a minute, even with the dashboard closed.

Each packet counts once at the custom rule that decided its action. Retries
and multiple packets from one connection can all count. An allow match
returns to normal forwarding checks and does not prove successful delivery.
Device and group exceptions can therefore reduce hits on a global block.

Choose **Reset statistics** in the details or **Reset all statistics** on
Rules. Resetting affects the displayed statistics for every administrator.
It leaves rules and system journal entries intact. Changing a rule's match,
scope or action starts a new count. Pausing and resuming retain the count.
The last saved totals depend on Redis persistence. A crash, reboot or policy
change can miss packets between the last check and counter replacement.

## Interface size

Under **Settings → System → Interface size**, drag the slider or use the
arrow keys to adjust the dashboard from 85% to 115% in 1% steps.
**Compact** resets the size to 95% (default). **Normal** returns to 100%.
The preview changes immediately. Your browser saves the size for this
dashboard address when you finish adjusting it.

## Navigation

Long pages have shortcuts above the cards. Select a shortcut to jump to
that section without adding a browser history entry. In Settings, choose
Accounts to expand Administrators and reach the owner password form.

The Flows cards show connection count and bytes sent and received for
the current page. Expand the historical totals for hourly and daily usage.

Only the Dashboard page shows the header hamburger menu; use it to open the
drawer and sign out. Every other page replaces the hamburger with a back arrow
in the title bar that follows browser history to the previous local page, such
as returning from VPN Routing to Devices or from Flows to the device list. If a
page was opened directly with no local history, the back arrow returns to
Dashboard. The desktop bottom bar switches between Dashboard and Settings.
Modal dialogs have a matching back arrow in their title bar that closes the
dialog. Page links such as `/dashboard/#/devices` can be bookmarked. All pages
share the same local sign-in.

| Page | Contents |
|---|---|
| [Diagnostics](#diagnostics) | Service health, network links and a searchable system log |
| Dashboard | Devices, notifications, rules, 12-hour performance timeline with hourly hover/focus ping tooltips, CPU, memory, load, traffic and link summary |
| Settings | Change the owner password, manage administrators, review software updates and reboot |
| Devices | Search, filters, approvals, quarantine and blocking, 12 devices per page and [device details](#device-details) |
| Security Timeline | Active Protect, intrusion, device, access and monitoring events |
| Application Usage | Ranked apps, transfer totals, observed minutes and top devices |
| Traffic History | Interface and device volume by interval, period totals and top devices |
| [Network Map](#network-map) | Logical WAN, LAN and VLAN branches, client search and device links |
| Notifications | Search, filter, acknowledge and review archived events |
| Network | Interface traffic, roles, addresses, link state and counters |
| Flows | Connections by device, history and pagination |
| Rules | Manage custom rules, inspect packet counts and preview outbound policy drafts |
| Geo-Blocking | Manage country and region rules and inspect packet counts |
| Network Performance | 12-hour timeline, recent events, ping samples, 24-hour latency, DNS and loss charts, monitoring settings |
| Speed tests | Ubuntu Internet and LAN tests |

Choose the **Flows** card in a device's **Device Details** dialog to open that
client's history. Back returns to the list. Drafts on the Rules page survive
navigation within this tab and clear when the page reloads or you sign out.

## Optional WAN access

A fresh interactive router install enables LAN HTTP automatically and leaves WAN access off.
For an existing confirmed router, run `sudo bash install-firewalla-ubuntu.sh --web-ui`.
This updates device controls and the dashboard, restarts FireApi and signs you out.

From LAN or the SSH tunnel, sign in and open **Network → WAN dashboard access**.
Choose **Turn on** and confirm. The page displays the current WAN URL.
Any IPv4 client that can reach that address can open the login page. The router must
have one private WAN IPv4 address. Never forward this port from the Internet.
HTTP exposes the key and session cookie to anyone able to intercept the connection.

The setting survives reboots and WebUI updates until you choose **Turn off**.
Turning it off over WAN disconnects that browser. Verify from LAN.
If DHCP changes the WAN IP, toggle access off and back on from LAN to bind the new address.

For emergency shutdown from SSH, run
`sudo rm -f /etc/firewalla/wan-web.enabled && sudo systemctl stop firewalla-wan-web`.
The unit is installed as a LAN service dependency. Its boot condition checks the saved
preference, so use `systemctl is-active firewalla-wan-web` to check actual availability.

## Traffic totals

Open **Flows**, choose a device or **This firewall**, then expand **Traffic totals**.
Select hourly or daily to see active UTC intervals across all pages. Sent and
received are relative to the selected device. The short summary above the table
covers only the current page. A DNS hint is an inferred name and may be inaccurate
when multiple sites use one IP. Direct TLS and HTTP names take precedence.

By default, details expire after 24 hours or when the shared 500,000-row cap is reached.
Hourly totals cover the current hour and 23 prior hours. Daily totals cover today
and six prior UTC days. Missing intervals can also mean capture was offline.

## Application Usage

Open **Application Usage** from the menu or the Top devices section in **Traffic History**. Select all devices or one device, choose a period and optionally filter by category. Apps are ranked by combined transfer volume. Each blue and orange bar shows the share of the filtered total downloaded and uploaded. Expand an app to see connection counts, the last observation and up to ten leading devices. Select a device to filter the report.

A device-minute means that one device recorded activity for an app during one minute. Multiple updates in that minute count once. Two devices using the same app in that minute count twice. Background activity counts, and long connections update in batches. These figures cannot measure foreground screen time.

Only flows attributed to LAN clients by Zeek contribute. Hostnames from TLS, HTTP and DNS hints are estimates of the service used. A DNS lookup alone does not identify app use. Inbound connections, DNS queries and traffic with missing or unmatched names appear under **Unclassified**. Encrypted tunnels and shared infrastructure can limit accuracy. Device totals can differ from WAN counters.

Reports use 60 minute buckets for one hour and hourly buckets for longer periods, including the current partial interval. The first upgrade imports retained device flows at their last recorded activity time. Details already pruned from storage cannot be reconstructed. New bytes are counted as Zeek reports them using the identity available at that time.

## Traffic History

Open **Traffic History** in the drawer or follow the link under **Interface traffic** on Dashboard or Network. The link carries over the selected interface. Choose a WAN, LAN, routed VLAN or device. Tap a bar, move the pointer or use the slider and arrow keys to inspect an interval. Blue shows download and orange shows upload. A gray tick indicates a measured zero. Gaps mean no reading was recorded.

| Period | Volume per bar |
|---|---|
| 1 hour | 1 minute |
| 24 hours | 1 hour |
| 7 days | 1 hour |
| 30 days | 6 hours |

Periods include the current partial minute or hour. Labels use browser time. Interface counters include local and routed traffic. WAN receive and LAN transmit count as download. A VLAN and its parent can see the same bytes, so avoid adding their totals.

**Top devices** ranks up to ten clients across Zeek captures by combined bytes for the chosen period. Select a row to chart that device. Zeek attributes bytes as connections close or publish updates. Capture coverage and timing can differ from interface counters. Changing the interface leaves this ranking network-wide.

Minute totals and interface totals accumulate after the upgrade. Previously recorded hourly device totals are available immediately. The live rate chart and the seven-day Flows summary remain available separately.

## WAN failover

Open **Network → WAN failover** after signing in again. Keep the existing
primary and LAN connected. A two-port router needs another Ethernet adapter
and an independent internet connection. No backup is selected automatically.

1. Configure the spare NIC in Ubuntu first. Use a different subnet and a
   higher IPv4 default route metric than the primary. For example, use 600
   on the backup if the primary uses 100. For networkd with DHCP, the Netplan
   setting under the backup interface is `dhcp4-overrides: {route-metric: 600}`.
   Check `ip -4 route show default`. Use a local console when changing Netplan.
2. Refresh the panel. Choose the backup, then **Enable failover**. Only an
   independent wired NIC with carrier, one global-scope IPv4 address and a
   distinct, lower-priority default route qualifies. Both uplinks need to
   allow ICMP echo. Ensure Ubuntu can resolve DNS over either uplink.
3. Wait for both checks to show reachable. From the main LAN, test a new
   connection and DNS, interrupt primary internet upstream of the router
   while leaving Ethernet up, then check the selected WAN and public IP.
   Restore the primary and repeat. A returning connection may need a new session.
4. **Disable failover** removes Firewalla's standby forwarding, NAT and
   temporary routing rules. Ubuntu retains its own addresses and routes.
   Disable first to choose a different backup.

Ubuntu probes 1.1.1.1 and 8.8.8.8 on each uplink every 10 seconds plus probe
time. One reply passes a round. Three failed primary rounds with a reachable
backup switch traffic. Three good primary rounds switch it back. If networkd
removes a default route, Linux can use the remaining one immediately. The
backup may consume metered data. No SSH or dashboard port opens on it.

Check `sudo systemctl status firewalla-standby` and
`sudo journalctl -u firewalla-standby -n 40` for problems. The service runs
only when configured. Management over a failed WAN can disconnect, so keep
LAN or console access during testing.

## Policy-based routing

1. Enable **Network → WAN failover** and confirm both uplinks are reachable.
2. In **Network → Policy-based routing**, select a LAN device, group or
   enabled routed VLAN. Choose **Backup** or **Primary** and save. Selecting
   the same target again updates its preference. Up to 64 targets are supported.
3. Wait for the next WAN check (usually 10–15 seconds). Start a new IPv4
   connection from the client and verify the public address. The dashboard's
   own speed tests run on Ubuntu and do not represent client routing.

A device wins over its groups. The first matching group wins over other groups
and the VLAN. Use **Move up** to change group priority. For example, prefer
Backup for a Guest VLAN and Primary for one laptop on it. **Remove** lets
the next matching rule or ordinary failover decide. Remove dependent rules
before deleting a group or disabling, deleting or retagging a VLAN.

Backup sends internet traffic through the secondary while its health check
passes. Primary follows normal primary/standby failover and overrides broader
Backup rules. Either preference can use the other WAN during an outage.
Disabling failover pauses preferences. They resume when a backup is enabled.
Changes can interrupt connections. Local routes, router-generated traffic,
gateway DNS lookups, IPv6 policy and LAN access permissions are unchanged.

## Addressing

### DHCP reservations

Select a known device to fill in its MAC, current address and network, or
enter a MAC manually. Choose **Reserve IP** to keep the current IP or change
it to a free address on that LAN. Addresses may be inside or outside the
dynamic pool. The router rejects the gateway, network and broadcast addresses,
duplicates and conflicts with another client's active lease or neighbor entry.
Check manually configured devices too, since an offline static host may be invisible.

If the page shows **Reboot pending**, reboot the upgraded router once.
After that, changes reload the affected dnsmasq instance. Renew the client's
lease or reconnect it. Existing leases are left intact. For phones, use the
MAC the phone actually presents on this Wi-Fi network. **Remove** releases
the reservation. To change a saved entry, remove it and reserve the new value.

### Static routes

For example, if a downstream router at 10.10.0.2 serves 192.168.50.0/24,
select **Main LAN**, enter `192.168.50.0/24` and `10.10.0.2`, then choose
**Add route**. Use `/32` for a single host. The next hop must be reachable
on the selected interface. Ensure the downstream router has a return path.
Test with a client and check `ip -4 route get 192.168.50.1` on Ubuntu.

LAN routes allow clients on that same LAN to initiate connections through
the downstream router, subject to device policy. They add no cross-LAN
permission. WAN routes use existing forwarding and NAT. More specific routes
take precedence over WAN preferences. A static route does not switch gateways
during failover. Remove dependent entries before disabling or renumbering a
VLAN or disabling the backup WAN. If a route is inactive, check the interface
and gateway before removing and re-adding it.

## VLANs

Use **VLANs** to create a tagged interface on the confirmed LAN. Leave the
existing LAN untagged. Enter a unique name (up to 32 characters) and an ID
from 1 to 4094. For example, Guest with ID 30 creates `fwv30`. Clear
**Enabled** to save the definition without creating a live interface.

Use **Refresh** to read carrier status and counters since link creation.
**Edit** can rename, retag, enable or disable a VLAN. **Delete** removes its
definition and managed link. Retagging or disabling interrupts that tagged
interface. A conflict indicates another link is using the name or tag.

### Route a VLAN

1. Keep your management connection on the existing network. Configure the
   switch or AP uplink to carry the chosen VLAN tagged alongside the untagged LAN.
2. In **VLANs**, edit Guest (ID 30), select **Route IPv4** and enter a unique
   gateway such as `10.30.0.1`. Leaving the field suggests `10.30.0.100`
   through `10.30.0.249`. Change either address as needed. The gateway must
   be outside the pool. Leave **Enabled** checked and save.
3. Refresh and look for **Routed**. Assign a test SSID or access port to VLAN
   30 and renew the client's lease. Verify a `10.30.0.x` address, gateway and DNS
   `10.30.0.1`, then test name resolution and internet access without cellular data.
4. Repeat with another private /24 for additional LANs. Clearing **Route IPv4**
   removes routing and DHCP while keeping the tag. Changing an active LAN
   restarts its resolver and may require clients to renew their leases.

A carrier signal alone does not verify the switch or AP configuration.
Each routed VLAN uses its own DNS cache forwarding to Ubuntu's local resolver.
Main-LAN DNS filtering, DoH selection and Zeek attribution are not extended
to these networks. The main dashboard listener stays on its existing address.
Default forwarding permissions are limited to the WAN and established return
traffic. Clients on the same VLAN can still communicate at layer 2.

### Inter-LAN access

In **VLANs → Inter-LAN access**, select **From** and **To**. Choose TCP or
UDP and a destination port, Ping, or All IPv4. Review the direction and
confirm **Allow access**. Up to 64 rules can link the main LAN and routed
VLANs. Both networks must be online to grant access.

For example, to reach printers from the main LAN, select **Main LAN → Printers**
and **TCP 631**. Test using a printer's IP. All main LAN devices can now
connect to that port on any device in Printers, subject to device policies.
Replies are allowed. Printers cannot initiate connections back without a
separate rule. Discovery broadcasts do not cross LANs.

**Revoke** removes the exception, including forwarding for existing connections.
Revoke dependent rules before deleting, disabling, retagging or renumbering
a VLAN. Rules survive reboot. These controls do not open router services,
change IPv6 forwarding or isolate clients sharing a LAN.

## Storage

Open **Storage** for a snapshot of the filesystem containing the flow database,
its file size and reusable space, Redis memory and the local alert count.
Choose **Refresh usage** to update these numbers. A low-space warning appears
below 1 GiB or 5% available, whichever threshold is larger.

Set flow details to 1, 3, 7, 14 or 30 days and 50,000 to 500,000 shared rows.
The first limit reached wins. Shortening either limit asks for confirmation
and permanently trims older details. Raising limits cannot recover deleted
records. Use **DNS Logs** for DNS retention.

SQLite reuses empty pages. **Compact flow database** rewrites the file to
release that space. Run this during a quiet period because the API and flow
collection can pause. The button requires reusable pages and free space
greater than twice the file size plus 256 MiB.

## Ad Block

**Overview** selects Off, local lists, subscriptions or HaGeZi Normal.
Both online modes include enabled subscriptions and local rules.
Expand DNS settings to change the network
default, redirect conventional DNS, or block port 853. Encrypted DNS on port 443
and traffic inside VPNs can bypass these rules.

**Devices** shows inherited settings and per-MAC overrides. Use the Ad Block
button on a device to jump to its row. Off at the network master switch clears
filtering for everyone. To filter just selected devices, keep a list active,
clear the inherited default and turn those devices on.

**Blocklists** searches cached Normal and your two local lists. Enter plain
domains without URLs or wildcards. Allow entries cover all subdomains and
override blocking. Recent matches also have an Allow button.

With Phase 6H enabled, **Native blocks** counts Firewalla dnsmasq ACL block
records. Each repeated request counts. An IP-only row means the resolver
could not identify the MAC. Use the device's MAC row to change its policy.
Counts switch sources when you switch resolvers. They are never added together.

With Ubuntu DNS, statistics are estimates. A hit needs a LAN DNS NXDOMAIN reply, a matching
filter rule and a filtered MAC. A naturally missing domain may match a rule.
Unobserved traffic, cached answers and capture gaps can reduce counts.
Clear statistics deletes saved matches and leaves settings unchanged.

## DNS Logs

With native DNS running, sign in and open **DNS Logs**.
Search a domain, IP or MAC, or select a device and decision. New records are
imported about every 15 seconds. Allowed means the native ACL passed the
query. It does not guarantee the domain resolved or a website was visited.
An IP is shown when the resolver could not identify a MAC. Queries from the
router, exempt devices and DNS that bypasses the native listener are excluded.

**Block** and **Allow** edit the local lists for all filtered devices, including
subdomains. The opposite exact entry is removed. Review broader allow rules
in **Ad Block → Blocklists**. A change affects future requests, not earlier rows.

**History settings** defaults to seven days or 100,000 decisions, whichever
comes first. Shortening retention deletes older rows. Off clears saved history
and stops new database entries. The resolver still buffers decisions in memory
for up to a minute and collects separate Ad Block statistics.

## Blocklist subscriptions

Open **Ad Block → Subscriptions** and enter a name and a direct, public HTTPS
link to a trusted list. Subscribe downloads and validates it immediately.
Choose the filtering mode under **Overview**.

| Mode | Active lists | Daily downloads |
| --- | --- | --- |
| HaGeZi Normal + subscriptions + local lists | Normal, enabled subscriptions and local rules | Normal and enabled subscriptions |
| Subscriptions + local lists | Enabled subscriptions and local rules | Enabled subscriptions |
| Local lists only | Local rules | None |
| Off | None | None |

**Update lists** refreshes all active remote lists. **Refresh** fetches one
list even when paused. **Pause** removes its rules and stops automatic
downloads. **Resume** tries to fetch it again. If the download fails, the
previous copy remains available and the row shows the failure time.
**Remove** deletes the subscription and its cached domains. **Browse** opens
the downloaded list under Blocklists. Use Allow to exempt a domain and its
subdomains across all lists. A domain shared by two lists stays blocked
until both sources are removed or it is allowed.

Use one domain per line, a leading `*.` wildcard, or a hosts entry like
`0.0.0.0 ads.example.org`. Wildcards cover the base domain too. Choose
domain-only exports instead of browser filter syntax. The router accepts
up to eight feeds of 8 MiB each and 250,000 combined subscription entries.
Use port 443, a hostname with a public IPv4 address and an uncompressed file.
Redirects, credentials, query strings and fragments are rejected.

## DNS over HTTPS

Under **Network → DNS over HTTPS**, select Cloudflare, Google or Quad9 and
choose **Test and apply**. The router checks a lookup through the candidate
proxy over local UDP and TCP before switching. The setting survives restarts.
**Proxy running** reports service state. Use Test and apply again to repeat
the connectivity test.

Encryption covers upstream queries from the LAN DNS listeners, including
devices exempt from ad blocking. Client-to-router DNS remains conventional
DNS. Ubuntu's own system resolver, client VPNs and clients bypassing the LAN
resolver are outside this setting. The selected provider receives queries.

If the provider becomes unavailable, uncached queries can fail. Choose a
different provider or select **Off → Use router DNS** to restore your original
upstream. Off leaves filtering, device policies and DNS Logs unchanged.

### Family

On older Ubuntu routers run `sudo bash install-firewalla-ubuntu.sh --family` and sign back in.
Both network defaults start off. In **Family → Device overrides**, find a device and choose On, Off or Inherit
separately for the adult filter and SafeSearch. Inherit follows the network default. Turning off a default
leaves explicit On overrides in effect. A new private MAC inherits the defaults.

The first activation downloads the adult list or resolves SafeSearch targets. Wait for the saved state.
Test with fresh DNS queries from the selected client. DNS Logs labels adult blocks separately.
Ad Block allow rules do not exempt a site from family protection. See [limits and recovery](../CHG-NOTES/phase-6l-family.md).

### Family bypass protection

After upgrading with `--family`, either active Family setting also applies bypass protection.
**Family** shows the extended list's last download. **DNS Logs** identifies blocked bypass domains.
IP and protocol drops appear only in firewall counters. A device needing a work VPN can be exempted
by setting both Family overrides to Off. This also removes its adult and SafeSearch restrictions.
See [coverage and verification](../CHG-NOTES/phase-6m-bypass.md).

### Device schedules

Open **Devices → Schedule** beside a LAN client. Verify the time zone, which starts with your
browser's zone. Set up to eight weekly windows per device. Each day marks the start of a window.
For example, Sunday 21:00 to 07:00 ends Monday morning. The start is included and the end is excluded.

- **Bedtime** pauses internet during that window.
- **Access hours** restricts internet to the union of the access windows. Days with no matching
  window stay blocked. Bedtime wins on overlaps.
- Manual blocks, quarantine and other firewall restrictions still apply during access hours.
  To remove a schedule, choose **Edit schedule**, remove every window and save.

The Ubuntu router enforces the saved time zone even with the browser closed. A client changing
its MAC address is treated as a different device. Local traffic on the same switch may continue.

### Groups

Open **Groups → New group**, name it and select LAN clients. You can search by name or MAC.
Previously approved devices and existing members can be managed while offline. Save without
windows for a group you only pause manually, or add [weekly windows](#device-schedules).
Use **Edit group** to change membership, rename the group or change hours.

A device can belong to multiple groups. Any active pause or bedtime blocks internet. Access
hours must satisfy each applicable schedule. Resuming or deleting one group keeps other
restrictions in place. **Devices** shows membership and an active reason for a pause.
Ad Block, Family DNS and quarantine remain separate controls.

### Live outbound rules

On a confirmed router, upgrade with `sudo bash install-firewalla-ubuntu.sh --rules`.
Open **Rules → New rule**, choose **Applies to**, then select Block or Allow.
Choose the firewall for all routed clients, the main LAN or a routed VLAN for one
network, or a device or group. A missing network leaves its rules inactive.
Remove or reassign its rules before deleting a VLAN.

Expand **Schedule and expiration** to limit when the rule applies. Choose a weekly
time zone and **Add active hours**. Select the days each window starts. A Monday
22:00–06:00 window continues through early Tuesday. Both Allow and Block apply
only inside the selected windows. Leave hours empty for continuous coverage.
**Expires** uses the browser’s displayed time zone and overrides all windows.
Expired rules remain editable with their counters. Clear the date to reuse a rule.

Save applies the current selection immediately. The router checks time changes
each minute. If the timer fails, the last applied policy stays in effect.
An unresolved hostname or app block without saved IPv6 addresses can restrict
IPv6 across the entire selected scope. Check DNS before choosing the firewall.

The JSON preview below the live table remains a draft.

- **IP** accepts an IPv4 or IPv6 host or a prefix such as `192.0.2.0/24` or `2001:db8::/48`. Use the network address.
- **Port** accepts one destination port or an inclusive range such as `8000-8080`. Any protocol with
  a port matches TCP and UDP. A port may also narrow an IP or hostname rule.
- **Exact hostname** accepts a DNS name such as `www.example.com`. Enter each subdomain separately.
  The router checks A and AAAA records every minute. Shared IPs can affect unrelated sites, including when
  using Allow. Clients receiving different answers can miss the rule. Check the addresses and
  status in the table. Awaiting DNS means no current match. Using saved IPs means a stale block.

Manual pauses, schedules, quarantine, DNS protections and administrator rules retain priority.
Within the live list, priority runs from device to group to network to firewall. At the same scope level an allow wins.
Group membership updates apply automatically. A deleted group's rules stay inactive until
reassigned or deleted. The rules cover routed outbound IPv4 and IPv6 traffic, excluding access to the
router itself and direct traffic between clients on the same LAN.

### Application and category blocking

Run `sudo bash install-firewalla-ubuntu.sh --apps` on the confirmed router and sign back in.
Open **Rules → New rule**, select a device or group and choose **Application** or **Category**
under Match. The editor shows which apps a category covers. Save to apply the block across
all ports. Disable or delete it from the live table to restore the previous policy.

The local catalog covers only the listed apps. The router resolves the bundled hostnames and
checks recent Zeek flows for additional matching names every minute. The table shows the
number of resolved names and distinct blocked IPv4 and IPv6 addresses. **Partial DNS** means some names
did not resolve. **Using saved IPs** indicates cached addresses. **Awaiting DNS** means no
specific addresses are currently blocked by that rule.

**IPv6 restricted pending DNS** means a blocked name could not be checked
and has no usable saved AAAA answer. The affected devices temporarily stay
on IPv4. A successful lookup with no IPv6 addresses clears this restriction.
During a DNS failure, saved block addresses remain in effect and stale allow
addresses become inactive. The two address families refresh independently.

These are IP-based controls. Apps may still work over alternate endpoints, tunnels or
different DNS answers. Shared CDN addresses can interrupt unrelated sites. Test with one
client first. A category does not classify every service on the internet.

### Smart Queue

On the confirmed Ubuntu router, run `sudo bash install-firewalla-ubuntu.sh --qos`. Sign back in
and choose **Smart Queue**. Shaping starts off. Save changes to apply them.

1. Measure sustained internet speeds when the network is quiet. Set download and upload line
   rates slightly below those speeds. Use Mbps, from 0.1 to 10,000 in steps of 0.1.
2. Select **Enable Smart Queue**. **Add limit** lets you select a LAN device or group.
   Blank limits use the line rate. A limit above the line rate is capped by that line rate.
3. Choose High, Normal or Low priority. Higher priority gets first use of spare bandwidth
   under contention. A cap still applies. Unlisted clients share the normal default queue.
4. Select **Save Smart Queue**. To turn off shaping, clear the checkbox and save.
   Configured limits remain available for later use.

A group shares one upload and one download allowance. A dedicated device rule removes that
device from group queues in both directions. For overlapping groups, the first listed group
wins. Remove and re-add a group to move it to the end. Deleted groups have no effect.

Use a client speed test to check the result. The dashboard speed test originates on Ubuntu
and does not measure a client's queue. Only routed LAN/WAN IPv4 traffic is classified.
An access point, Wi-Fi or slower Ethernet link may limit throughput first.

### Notifications

Open **Notifications** for the latest 500 local events in the Android-style
card layout: colored event icon, title, description, timestamp and category.
The search field filters events. The filter icon next to **...** filters by
**New device**, **Latency** and **Internet connection** (multi-select with a
count badge and Clear filters). **Recent Events** shows unread notifications;
tapping the X on a card archives that notification. The top-right **...** menu
has **Mark all as read** and **Show archived notifications** (which toggles the
Archived section). Read/archived state applies to every dashboard session.
Dismissing the dashboard banner only hides it in this tab. Use **Devices** to
approve a pending MAC. Acknowledging a notification leaves the device policy
unchanged.

The dashboard polls authenticated `GET /v1/alerts` every 15 seconds. Send
`POST /v1/alerts` with `{"id":42,"through":false}` for one alert, or set
`through` to true to acknowledge through that ID, preserving newer arrivals.
The inbox remains available during a FireMain outage while FireApi is running.

### Security Timeline

Open **Security Timeline** in the drawer or follow the link from **Notifications**. Choose 1 hour, 24 hours, 7 days or 30 days. Search device names, MAC or IP addresses, interface names, destinations and event titles. Expand a row to see available evidence or select **Filter by device**. Times use your browser’s local zone.

- **High** covers Active Protect threat list matches and possible TCP scans.
- **Review** covers unusual DNS failures, quarantine or approval requests and sustained monitoring outages.
- **Info** covers new devices, releases, internet access changes and monitoring recovery.

Counts reflect the selected time, search and event type. Select a priority to narrow the list. Use **Older** and **Newer** to browse 25 events per page. Viewing the timeline leaves Alerts read status unchanged.

The timeline records observed alarms. It cannot establish that an attempted connection succeeded or was blocked. An intrusion rule expiry describes the response recorded at detection time. Check current enforcement separately. Monitoring gaps or changes between polling intervals can leave missing events.

FireApi keeps the newest 10,000 security events for up to 30 days in alerts.sqlite, separately from the latest 500 inbox notifications. Matching inbox events import once on upgrade. Quota notices stay in Alerts. History remains readable while FireMain is unavailable if FireApi and its database are running.

### Geographic blocks

In **Rules → New rule**, choose a device or group. Under **Match**, select
**Country or territory** or **Region**. Selecting a region shows its members.
Select the direction and save to block matching IPv4 traffic across all ports. Use **Disable** to pause it.

The editor uses the applied local GeoIP database. IP reassignment, proxies, VPNs and
shared hosting can make the mapped location differ from the service location.

### Quotas

Open **Quotas → Add quota** and choose a device or group. Enter a whole number
of MB or GB (1 GB = 1,000 MB). Daily, Monday weekly and first-of-month periods
reset at router midnight. The displayed reset instant uses your browser's time zone.
The page shows upload and download totals, remaining allowance and metering status.

Current group members share a cap. A device subject to multiple quotas needs
remaining allowance on all of them. Raising or removing a quota preserves recorded
traffic and other restrictions. The router counts traffic even before you create
a rule, starting when Phase 6V begins recording. See the [coverage limits](../CHG-NOTES/phase-6v-quotas.md).

### Device identity

Under **Devices**, select **Identity** below a discovered device's name. The
dialog shows the lease name, MAC vendor and available evidence for device type,
brand, model and OS. Search accepts those fields and “private MAC”. A locally
assigned address skips vendor lookup. Conflicting client signals are shown
separately. Estimates never change an administrator label, approval or policy.

### Active Protect

Run `sudo bash install-firewalla-ubuntu.sh --protect` to upgrade a configured
router. Sign back in and select **Active Protect**. Paste public IPv4 addresses
and domains into the local list, one per line, then save. Fresh 7G.1 installs
also offer the [IPsum level 8 list](https://github.com/stamparm/ipsum).
Under **Threat subscriptions**, enter a name and a direct public HTTPS URL,
choose **Hourly** or **Daily**, then select **Subscribe**. IPsum defaults to daily.
Each list supports refresh, pause, resume, schedule changes and removal.
Pausing stops automatic downloads and removes that list from protection.
Off stops protection but leaves subscription updates scheduled.

Use one public IPv4 address per line with optional # comments. No CIDRs,
hostnames, redirects, credentials, query strings or compressed downloads.
Limit each list to 64 KiB and all eight lists to 512 distinct enabled IPs.
Failed downloads retain the last good copy for up to 72 hours from download.
The router checks schedules every minute, even with the browser closed.
Allow another minute for policy changes to take effect. Subscriptions and
downloaded IPs are separate from local indicators and excluded from backups. Monitor mode alerts on
matches. Block mode applies all lists to LAN forwarding. Off stops both.
The list is downloaded separately from GitHub and may include false positives.
The local list remains editable when the download fails.
See **Notifications** for recent matches. Capture must be running on the LAN.

Authenticated `POST /v1/policy/protect` replaces the list with a revision check.
For example, the initial request can be
`{"revision":0,"mode":"monitor","targets":["example.test"]}`.
Use lowercase unique entries, at most 512 total including 32 domains and
10,000 serialized characters. Modes are `off`, `monitor` and `block`.
Turning protection off keeps the list. See [limitations](../CHG-NOTES/phase-6x-protect.md).

### Intrusion Detection

Upgrade a configured router with `sudo bash install-firewalla-ubuntu.sh --intrusion`.
Sign back in and check for **LAN capture live** under **Intrusion Detection**.
Review **Notifications** in Monitor mode before selecting Prevent. Both Monitor and Off
clear temporary rules. The Active Protect threat list operates independently.

Authenticated `POST /v1/policy/intrusion` accepts a mode and the current revision,
for example `{"revision":0,"mode":"monitor"}`. Modes are `monitor`, `prevent` and
`off`. Stale edits return HTTP 409. The dashboard reads `policies.intrusion` and
`policies.containment` from the snapshot. See [coverage](../CHG-NOTES/phase-6y-intrusion.md).

### Manage and check rules

On an existing router run `sudo bash install-firewalla-ubuntu.sh --policies`
and sign back in. Open **Rules** and search by ID, device, group, destination
or port. Filter by action or disabled status. The header checkbox selects the
visible rows. Changing the filter clears the selection. Review the selected
count before confirming a bulk change. Deletion is permanent.

In **Rules → Check a connection**, choose a device and its source network, then enter the destination
IPv4 or IPv6 address, TCP or UDP, and destination port from a flow. The result shows
which rule wins and which others also match. An allow returns control to
FireRouter. A missing match leaves the decision to the rest of the firewall.
Run the check again after a policy or DNS change. See the
[diagnostic scope](POLICIES.md#outbound-connection-diagnostics).

## Device insights, notification preferences and app limits

- **Devices → More information** shows advertised services and Wake on LAN.
- **Notifications → Device alerts and exceptions** configures presence delays,
  usage spikes and scoped mutes. Security history remains available.
- **Quotas → Daily app time** manages shared limits and local approvals. An
  affected device can request time on the LAN sign-in screen.
- **Security Timeline → Intrusion** includes optional local Suricata alerts.

See the [Phase 13 guide](../CHG-NOTES/phase-13-device-insights.md) for
coverage, timing, optional signature import and hardware checks.

## NAT

### Inbound exposure

Open **NAT → Inbound exposure** and choose **Refresh evidence**. Existing
installations can update with `sudo bash install-firewalla-ubuntu.sh --exposure`.

- **Configured forwards** shows the primary WAN port, permitted source,
  LAN target and saved enabled state. Check the warning if runtime differs.
- **Observed inbound endpoints** groups TCP and UDP flows from public source
  addresses by target, interface, local address, protocol and port. It shows
  the latest source and activity, plus a count of matching records. It reads
  up to 10,000 recent flow records from the past day and displays up to 100
  endpoints. Retained observations can remain visible when Zeek is offline.
  On LAN, a WAN forward from 8443 to 443 can appear as port 443. Capture
  coverage, NAT and other routing paths prevent a definitive match.
- **Detected UPnP mappings** reads existing local FireRouter lease files for
  the LAN and routed VLANs. Missing or unreadable files have their own status.
  No upstream router is queried and no UPnP service is started.

These sources do not verify public reachability or list every listening service.
The view does not change firewall rules. See **IPv6** for IPv6 service rules.

### Manage forwarding

On a confirmed router, open **NAT**. Add a forward, review the disabled row
and click **Enable**. For example, forward primary WAN TCP 8443 to a web
server on LAN TCP 443. Enter a source like `192.0.2.10/32` to limit access
to one IPv4 address. Blank allows every WAN source. CIDRs must use their
network address and a prefix from /8 to /32. TCP 22, the management SSH port,
TCP 80, TCP/UDP 53 and UDP 67–68 are reserved.

Use a static IP outside the DHCP pool or reserve the address under **Addressing**
and renew the lease first. Confirm the intended device owns that IP. The rule
targets an address, so remove it before reassigning the device. Same-LAN
loopback separately lets clients on the target LAN use the router's WAN IP.
The server sees the LAN gateway as the source of those connections. If the
WAN address changes, disable and re-enable loopback forwards to refresh it.
With an upstream NAT router, forward the external port there too, to the
Firewalla WAN IP. Test externally from a different network.

Under **Outbound NAT exceptions**, select the originating LAN, outgoing
WAN and routed destination. Add a return route upstream before enabling.
Existing connections can keep their previous translation. Test with a new
connection. Disable a rule to keep it for later or remove it before changing
the associated VLAN, reservation or backup WAN. Up to 64 rules can be saved.

## IPv6

The **IPv6** page manages dual-stack routing on the primary WAN. Keep IPv4
working for management and rollback. The current IPv4-only configuration is
the default. Upgrading alone leaves IPv6 forwarding off.

1. Choose **DHCPv6 prefix delegation** if the upstream router delegates a
   prefix to this router. A WAN IPv6 address alone does not establish delegation.
   A /56 request is a hint. A /64 allocation leaves room only for the main LAN.
2. Alternatively choose **Static routed prefix** for a network your upstream
   router routes to this firewall. Leave both WAN fields empty for router
   advertisements, or set the WAN address with its prefix length and an on-link
   gateway. Keep the WAN network separate from the LAN allocation.
3. Main LAN takes subnet 0. Set a unique positive decimal subnet number on
   each participating routed VLAN. For example, a /60 allows numbers 1–15.
   Blank leaves the VLAN IPv4 only. Clients configure addresses using SLAAC.
4. Leave DNS on IPv4 for per-device overrides. Optional IPv6 DNS advertises
   the router's link-local address and uses that LAN's dnsmasq configuration.
   Direct forwarded DNS and DNS over TLS on ports 53 and 853 are blocked.
5. Save and reboot. Addressing changes stop current IPv6 forwarding immediately.
   Router advertisements can continue until restart. Refresh to see the WAN
   default route status, active /64 networks and gateway addresses.
6. Add TCP or UDP rules with a canonical device IPv6 address, destination
   port and optional remote prefix. An inbound exception exposes the service
   directly without NAT. Outbound blocks apply to that address only. Rules
   take effect immediately. Review them when a device changes privacy address
   or the ISP renumbers a prefix. Addresses outside the active subnet do not
   match and saved rules can resume if the old prefix returns.

Device pauses, schedules, enforced quota blocks and compatible service rules
apply to IPv6. Family Protect and SafeSearch can keep clients on IPv4. Domain and app
blocks target individual IPv6 destinations when DNS data is available. Inter-LAN grants on the VLAN page also
apply to participating IPv6 networks. WAN failover, WAN preferences and
IPv4 threat address lists remain IPv4-specific.

Check `systemctl status firewalla-ipv6`, `ip -6 route` and
`sudo ip6tables -S FW6_ROUTE` after enabling. To turn routing off, remove
VLAN-specific rules before deselecting their networks, choose **Off**, save
and reboot. If dashboard access is unavailable, move
`/etc/firewalla/ipv6.json` aside from the local console and reboot.

## Local DNS

Open **Local DNS** to publish a name shared by the main LAN and routed VLANs.
This makes the name visible across those networks. Firewall segmentation still
controls access. Select a known device or enter an IPv4 or IPv6 address.
Selecting a device copies its current IP. Reserve the IP under **Addressing**
or use a static address to keep the name accurate.

- Enter `printer` for `printer.home.arpa` or specify a full name. Use the
  full name on clients. The `.local` suffix is reserved for multicast DNS.
- Add the same name with separate IPv4 and IPv6 addresses for dual stack.
  Remove and re-add a row to change it. The limit is 128 records.
- Enter up to three upstream server IPs in order. Use reachable DNS servers
  on port 53. Saving checks syntax and local loops but does not guarantee
  reachability. Clear the fields and save to return to automatic or configured
  router defaults. DoH remains exclusive while selected. Turning it off
  activates the saved servers.
- Upgrades require one reboot. After that, edits reload dnsmasq without
  restarting routing. Older setups without the managed DoH upstream file
  need a reboot for upstream changes. Client DNS caches may retain old answers.

For a LAN gateway of `10.10.0.1` and a record pointing to `10.10.0.50`,
test from a LAN client with `dig @10.10.0.1 printer.home.arpa A` and
`dig @10.10.0.1 -x 10.10.0.50`. Use `AAAA` for IPv6.

### Phase 9A — WireGuard server

Open WireGuard on a trusted management network. Save a free private /24 and UDP port to generate the server identity. Enter the public endpoint hostname or IPv4 address for the device template. Generate a key pair on each device, add its public key and a unique tunnel IP, then use Settings to complete the profile locally. Verify public keys independently over a trusted channel. Enable the server and forward its UDP port on any upstream router. Refresh for handshake time and transfer counters.

Peers can reach the main LAN and gateway DNS. Internet access also permits destinations on the primary WAN, including the upstream network. IPv6 stays outside this tunnel. Removing the last peer stops the server.

### Phase 9B — WireGuard client

In WireGuard → WireGuard client, generate a key and register its public half on the remote server. Enter the assigned tunnel IPv4 address, server public key, endpoint and UDP port. Save, connect and refresh to check the handshake and counters. Disconnect before editing.

For an existing provider profile, put a root-owned mode 0600 file at /root/provider.conf, disconnect and run this on Ubuntu. Import replaces the client identity and leaves it disconnected.

```sh
sudo env NODE_PATH=/opt/firewalla/firerouter/node_modules /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/wireguard.js import-client /root/provider.conf
```

Use one IPv4 address and one peer. A preshared key is optional. DNS and MTU directives are ignored. Hooks and unsupported directives are rejected. Refresh and review before connecting.

Use up to 16 non-overlapping IPv4 CIDRs or 0.0.0.0/0. Routing starts immediately, even before a handshake. A down peer can interrupt connectivity. Router DNS, connected networks, static routes, VLANs and IPv6 keep their existing paths. Enable the Phase 9E kill switch to prevent forwarded traffic from falling back to WAN.

### Phase 9C — OpenVPN server and client

#### Server setup

In **OpenVPN**, save a public hostname or IPv4 address, free UDP port and unused private /24 gateway ending in .1. Forward the UDP port to the firewall if it is behind another router. Peers get main LAN and gateway DNS access. The internet option also allows the primary WAN network. With the server disabled, issue a unique profile for each device on Ubuntu.

```sh
sudo env NODE_PATH=/opt/firewalla/firerouter/node_modules /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/openvpn.js issue Laptop
```

Transfer /root/Laptop.ovpn privately to that device. It contains a private key. Refresh the dashboard and enable the server. Revocation reconnects remaining peers and disables the server after the last peer. Use a new name for replacement profiles. Issued certificates last 825 days.

#### Client setup

Disconnect the client and place a root-owned mode 0600 provider file at /root/provider.ovpn. Import replaces the previous client profile and resets destinations to all IPv4.

```sh
sudo env NODE_PATH=/opt/firewalla/firerouter/node_modules /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/openvpn.js import /root/provider.ovpn
```

Use one IPv4 TUN remote with explicit port, UDP or TCP, inline CA, and inline certificate and unencrypted key or inline username and password. Use modern AEAD ciphers. Refresh, review the remote, save up to 16 non-overlapping IPv4 CIDRs and connect. The default 0.0.0.0/0 covers main LAN traffic except more specific main routes. Provider routes and DNS are ignored. Router traffic, VLANs and IPv6 keep their existing paths. Only one of the WireGuard and OpenVPN clients can run at once. With the Phase 9E kill switch off, WAN routing can resume when the tunnel stops.

Check startup with `sudo journalctl -u firewalla-openvpn@server -u firewalla-openvpn@client -n 40 --no-pager`.

### Phase 9D — Per-device VPN routing

Open **VPN Routing** or choose **VPN routing** beside a device. The default **Active VPN** preserves previous behavior. To tunnel only selected devices, set **Normal WAN** as the default, then save **Active VPN** rules for those devices or groups. For a single exception, keep the VPN default and give the device a Normal WAN rule.

Up to 64 rules are shared by WireGuard and OpenVPN. Only one outbound client can be active. Explicit device rules override groups, then the first matching group wins. Use **Move up** to change group order. Removing a rule restores inheritance. Rules follow MAC addresses, so a randomized MAC may need a new rule.

Only main LAN IPv4 traffic matching the active profile’s destination prefixes uses the tunnel. Static and connected routes, router DNS, VLANs and IPv6 keep their paths. Normal WAN respects existing WAN preferences and failover. Reconnect applications after changes. With the Phase 9E kill switch off, traffic can use WAN if the VPN stops.

### Phase 9E — VPN kill switch

Open **VPN Routing → VPN kill switch**. To protect just one device, set **Normal WAN** as the default, save an **Active VPN** rule for the device, then turn on the switch. With **Active VPN** as the default, protection covers the whole main LAN except Normal WAN overrides.

Protection stays on after a reboot or manual disconnect. Without a tunnel, protected devices lose forwarded internet access. With a split tunnel, only destinations reached through the VPN are available. Forwarded IPv6, routed access to other LANs and replies through WAN port forwards are blocked for those devices.

Same-LAN traffic and local gateway services remain available. The router’s own DNS queries can still use WAN. VLAN clients and devices assigned to Normal WAN are outside the switch. As with other MAC-based policies, a randomized MAC can change which rule applies.

## Site-to-site VPN

1. On both routers, open **Site-to-site** and select **Generate site key**. Verify the public keys through a trusted channel. Private keys stay on the routers.
2. Enter the other router’s public key and main LAN network on each side. For example, site A at 10.10.0.0/24 enters 10.20.0.0/24 and site B enters 10.10.0.0/24. The two networks must be distinct and must not overlap existing routes.
3. Give at least one side the other’s reachable hostname or IPv4 address and UDP port. The other can leave the hostname blank to wait for an incoming handshake. If the listener is behind NAT, forward its UDP port (default 51822) to its primary WAN address. No dashboard port forward is required.
4. Select **Save site**, then **Connect** on both routers. Refresh to check the last handshake and byte counters. Test a permitted service on a LAN host in each direction. The gateway itself remains protected.
5. Disconnect before editing. Disconnect both ends to retire the link.

### Device details

Open **Devices**, select a card and choose **Traffic, applications and security events**. Bookmark `#/devices/02:00:00:00:00:01` with the client's actual MAC to return directly after sign-in. Select **Devices** to return to the filtered list.

- Check the interface and subnet, last observation, groups and identity evidence. A private MAC change can create a separate device.
- Use the same controls as the list. Available actions depend on approval, device history and the installed services. Blocking internet access and quarantining a client remain separate actions.
- Review 24-hour traffic and the four largest application totals. Open either report for the selected MAC. Missing readings appear as dashes. Zeek needs visibility into the client's traffic.
- Review up to four recent security events from the past 30 days. Open the timeline to search by MAC. A saved offline device may have no current address or retained traffic.

### Network Map

Open **Network Map** from the menu, Dashboard or Network. Select Openwalla to inspect network settings or a device name to open its detail page. Expand a LAN or VLAN to see its clients. Search by network name, device name, MAC or IP address. Use **Show more** for branches with more than 12 matches.

The map refreshes with the dashboard every 15 seconds. It shows logical membership by FireRouter interface UUID. A bridged access point and its clients can appear side by side. The map cannot determine physical switch ports or Wi-Fi associations. WAN link state alone cannot establish internet reachability or which uplink a policy selects.

Unassigned interfaces, saved offline clients and clients without a matching LAN appear separately. A DHCP lease alone does not establish recent activity.

### Mobile navigation

At widths up to 900 CSS pixels, the bottom bar opens Dashboard, Devices, Flows, Notifications and Settings. Tap the current page's tab again to return to the top. Under device details, Devices returns to the device list.

Open the menu and type in **Find a page** to filter destinations. Press Enter for the first match or tap a page. Close the drawer with ×, Escape or a tap on the shaded background. Sign out at the bottom of the drawer.

At widths up to 700 CSS pixels, wide tables use cards with labels from their column headings. The same buttons, confirmations and selections remain in place when rotating the phone.

### Diagnostics

Open **Diagnostics** from the menu or Settings. The page reports uptime, CPU, memory, disk, Redis connectivity, FireMain observation age, Zeek capture status and FireRouter link states. If observations expire, link data disappears. Service history remains available while FireApi and its local database are running.

**Local services** shows systemd states and automatic restart counts. An active unit can still have application errors. Optional units may be absent or stopped. The dashboard refreshes every 15 seconds and the service sampler runs every 30 seconds. Brief changes between samples may be missed.

**System log** includes the initial service sample after FireApi starts, subsequent changes, and up to 25 recent FireMain and Zeek outage or recovery alarms. Search by service or state, select **Failures only**, or save all matching rows as JSON. Timestamps in the download are Unix milliseconds. The export excludes raw journal messages, credentials, device records and packet data. For detailed service messages use Ubuntu locally, for example `sudo journalctl -u firewalla@main -n 50 --no-pager`.

### Router maintenance

Open **Settings → Router maintenance** for local checks, encrypted backups, recovery planning and stability monitoring. The commands run in the Ubuntu terminal. The dashboard never asks for a backup passphrase. See the [operator guide](OPERATIONS.md) for the full replacement and rollback procedure.

### Software updates

**Settings → Software updates** shows the installed worker release, queued release and previous version. **Check now** reads the local feed. Automatic installation defaults to off and uses the router's 04:00 local timer. Installing or restoring workers signs you out. Rollback keeps live settings and disables automatic installation.

Run `sudo bash install-firewalla-ubuntu.sh --updates` to enable the controls on an existing installation. See [package approval, signing and recovery](../CHG-NOTES/phase-7e-updates.md).
