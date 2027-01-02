# Phase 3C · Local outbound policies and LAN discovery

Use a fresh [Ubuntu router stage](NETWORK.md). The unprivileged FireMain process
collects observations. The privileged network service initializes the dedicated
FIREWALLA_POLICY chain before starting dnsmasq. No LAN rules are enabled by installing
the observation services alone. Manual policies come from a root-managed file. Phase 5B optionally adds
authenticated device blocks. The dashboard accepts [validated live rules](DASHBOARD.md#live-outbound-rules) separately from manual JSON.

## Preview from the project root

```sh
export NODE_PATH="$PWD/.standalone/$(cat scripts/NODE_MODULES_REVISION.gold)/node_modules"
node standalone/policies.js preview standalone/policies.example.json
```

Edit a copy of [the example](policies.example.json) for the lab. Use a JSON array
of allow/block rules. Type mac matches a client source MAC. Types ip and net
match IPv4 destinations and optionally accept a nonempty scope of source MACs.
An optional tcp or udp protocol may include a numeric remotePort. Set disabled
to true to skip a rule. Unsupported fields are rejected.

Lower seq wins (1–3, default 2), then device scope, then allow before block.
An allow returns to the normal routing checks. Only LAN-to-WAN IPv4 packets are
evaluated. This does not isolate a client from its LAN, filter the router's own
traffic or block IPv6. It does not load the appliance PolicyManager, cloud
intelligence, scheduling, tags or DNS category filters.

## Apply on the Ubuntu lab host

A missing file at first startup means zero policies. Install an edited file
before starting the network service or reload a running service.

```sh
sudo install -m 0600 policies.json /etc/firewalla/policies.json
sudo systemctl reload firewalla-network.service
sudo iptables -nvL FIREWALLA_POLICY
redis-cli GET firewalla:standalone:network
```

Reload requires a file. An empty array clears manual rules. Dashboard blocks remain active. Validation or
iptables test failure leaves the running rules unchanged. Fix a rejected file
before restarting. The initial guard drops outbound traffic until the first
transaction succeeds. Stopping the network service removes the owned chain.

## Local sensors

Every 15 seconds the snapshot reports devices, WAN/LAN link state and byte
counters, last successful policy counts and sensor errors. Device discovery
reads dnsmasq leases and the Linux LAN neighbor table without probing clients.
Only REACHABLE updates lastActiveTimestamp. A lease alone gives unknown status.
Recent becomes idle after 30 minutes. History is in memory and resets with
FireMain. Policy counts indicate the last successful load, not kernel counters.

## Phase 5B

With Phase 5A and routing active, run
`sudo bash install-firewalla-ubuntu.sh --device-controls`. The dashboard restarts.
Sign in again and choose **Block internet** beside a test client. Try a new
website with cellular off. Check `sudo iptables -nvL FIREWALLA_POLICY` for
a matching MAC DROP counter. Choose **Unblock** and retry.

Blocks apply before manual policies on LAN-to-WAN IPv4 forwarding, including
traffic to the upstream network. Local Wi-Fi, DHCP, gateway DNS and LAN traffic
remain available. Phase 5A separately blocks routed IPv6. A new randomized MAC
appears as a different device. Unblocking leaves manual policy restrictions in
place. The dashboard can store up to 512 blocked MACs.

The root helper saves /etc/firewalla/device-blocks.json and restores blocks on
network startup or reload. If manual policies existed before upgrading or have
changed on disk, review them and run `sudo systemctl reload firewalla-network`
before using device controls. For errors inspect
`sudo journalctl -u 'firewalla-device@*' -n 30 --no-pager`.

## Phase 5C · Manual quarantine

Use the same `--device-controls` update on a running Phase 5A or 5B router.
The installer checks nftables ingress and egress support on a temporary
interface in an isolated network namespace. The interactive setup includes it.

| Dashboard action | Effect |
|---|---|
| Block internet | Drop LAN-to-WAN IPv4 forwarding for this MAC. Keep DHCP and DNS. |
| Quarantine | Drop frames from this MAC and unicast frames addressed to it on the router LAN port. This also blocks DHCP and DNS at the router. |
| Release | Remove quarantine only. A separate internet block stays in effect. |
| Unblock | Remove the dashboard internet block only. Manual policies and quarantine remain. |

Select a test client, not the AP. Verify with `sudo nft list table netdev firewalla_quarantine`
while quarantined. Use the Quarantined filter to release offline entries. Reconnect
Wi-Fi if the lease expired. The table disappears after the last release.
The root helper stores up to 512 MACs in /etc/firewalla/device-quarantine.json.

Traffic switched within the AP or another switch bypasses the router. For
peer isolation use AP client isolation or a separate VLAN. Broadcast and
multicast frames can still reach a client. A new MAC needs a new decision.

## Phase 5D · Automatic quarantine

Update a running 5A or later router with `sudo bash install-firewalla-ubuntu.sh --device-controls`.
The interactive installer includes the feature. It starts off.

1. Under Devices, turn on **Automatically quarantine new devices**. Review the
   list of detected LAN devices before accepting. Include your bridged AP.
   This trusts the displayed MACs, even if a search or filter hides them in the
   table. Separate manual restrictions stay in effect.
2. Connect a new client. Unknown MACs are blocked at LAN ingress before DHCP,
   so they may appear by MAC alone. Allow up to two 15-second polling cycles.
3. Under **Pending approval**, verify the MAC on the client and click **Approve**.
   Reconnect Wi-Fi or renew DHCP. Previously approved devices stay trusted after
   reboot. A different randomized address requires another approval.
4. Switching off stops new admissions to the queue. Already pending devices
   remain restricted until approved. Manual quarantine and internet blocks
   have separate release buttons.

The mode, approved MACs and collected pending entries live in root-managed
/etc/firewalla/new-devices.json. Up to 512 pending and 4096 approved entries
are stored. Unknown devices stay blocked while enabled even if the pending
queue fills or the dashboard is offline. Discovery resumes on new traffic.
A MAC identifies an interface, not a person. This does not isolate peers
on the same switch or Wi-Fi bridge. Keep upstream SSH or console access.

## Phase 5E · Approved devices

Under **Devices → Approved**, search by name, IP or MAC. The list includes
offline approvals. Match the MAC to your client before choosing **Revoke &
quarantine**. Avoid selecting the AP or another shared network device.

After confirmation, the device moves to **Pending approval** and the router
blocks it even with automatic quarantine off. Use **Approve** to reverse the
decision. Renew DHCP or reconnect Wi-Fi if needed. Manual quarantine and
internet blocks remain independent. If all 512 pending slots are occupied,
review the queue first. Traffic switched entirely within the AP bypasses the router.

## Custom rule scope and timing

Use a device MAC, a group tag such as `tag:1`, `intf:0` for the main LAN,
`intf:20` for routed VLAN 20, or `firewall` for all routed clients.
FireRouter supplies interface names. Unknown network IDs cannot create a
rule. Device matches take priority over groups, then networks, then firewall.
Allow wins at equal priority. Quarantine and device pauses remain independent.

Optional fields on a rule can be combined or omitted.

```json
{"schedule":{"zone":"America/New_York","windows":[{"mode":"access","days":[1,2,3,4,5],"start":"22:00","end":"06:00"}]},"expiresAt":1893456000000}
```

Use one to eight active windows. Sunday is 0. The start day determines
overnight coverage. Expiration is an absolute Unix timestamp in milliseconds.
The applied snapshot records inactive reasons and network bindings for
diagnostics and rollback. The existing minute timer reconciles transitions.

## Custom IPv6 destinations

Use the existing custom rule endpoint and `type=ip` for an IPv6
literal or an aligned prefix such as `2001:db8:10::/48`. Leave out brackets,
zone IDs and host bits in network prefixes. Host rules compile as /128.
Exact names use independent A and AAAA caches. Both address families share
the original rule ID, packet counters, port restrictions and exception order.
The administrator JSON draft stays IPv4-only for IP and network destinations.

## Application and category targets

The live editor accepts `app` and `category` rules using IDs from the authenticated
dashboard catalog. These require `action=block`, `protocol=any` and an empty port.
The shared rule compiler uses Firewalla's app_block action and expands group membership
before installing MAC-scoped IPv4 and routed IPv6 drops. Existing device and group exception ordering
still applies. See [coverage and limitations](DASHBOARD.md#application-and-category-blocking).

## Smart Queue

The authenticated device helper serializes [Smart Queue](DASHBOARD.md#smart-queue) updates
with group and firewall changes. QoS only assigns bandwidth. It does not grant access or lift
a block. Device overrides take precedence over group membership for queue selection.

### Country and region rules

The existing authenticated rule endpoint accepts `type` values `country` and
`region`. Use a catalog key such as `CA` or `northAmerica` for `target` and
a device MAC, group tag, network ID or `firewall` for `scope`. These rules require `block`,
protocol `any` and an empty port. Regular device and group ordering still applies.

The compiler matches IPv4 and routed IPv6 destinations using separate shared
hash:net sets. Use `direction` values `outbound` (default), `inbound` or
`bidirection`. Inbound IPv6 matches the firewall or a forwarded destination network.
Only enabled rules with members need a set. The policy lock covers set creation,
iptables validation, publication and cleanup. Country and region IDs persist
in custom rules and encrypted backups. Kernel sets are rebuilt at startup.
Restoring a geographic rule requires an installation with Phase 6U support.

### Data quotas

Authenticated `POST /v1/policy/quotas` replaces up to 64 unique target rules.
Send the current revision and rules only. FireApi derives usage from its local
flow archive and checks the group revision with the policy helper.

```json
{"revision":0,"rules":[{"scope":"tag:1","period":"monthly","limitMB":10000}]}
```

Scopes are device MACs or existing group tags. Periods are `daily`, `weekly`
and `monthly`. The integer limit is 1 to 1,000,000,000 decimal MB. Exceeded
quotas use the same pause path as schedules, before custom allow rules. FireApi
reconciles every 15 seconds. The schedule timer also releases expired pauses.

## Outbound connection diagnostics

Authenticated `POST /v1/policy/diagnose` accepts a single new outbound IPv4 or IPv6
connection description. The destination must be a literal IP and the port
must be an integer from 1 to 65535. Optional `network` selects the source
network (default main LAN). For inbound IPv6 Geo-Blocking checks it selects
the forwarded destination network. Omit it to check the router itself.

```json
{"mac":"02:00:00:00:00:01","ip":"192.0.2.10","protocol":"tcp","port":443}
```

To preview new inbound IPv6 sources against firewall-wide geographic rules,
send only `{"mac":"firewall","ip":"2001:db8::1"}`. This checks country and
region policy independently of service exceptions. An inactive IPv6 router
reports the simulation as a preview.

The device service reads the applied snapshot under the policy lock. A manual
file digest mismatch returns HTTP 409. Review the administrator file before
reloading it. A successful response contains `decision`, ordered `matches`,
`notes`, the custom rule revision and the snapshot timestamp. Decisions are
`block`, `allow` or `pass` (no match). DNS, external chains, routing and live
packet counters are outside the simulation.

Bulk edits use authenticated `POST /v1/policy/rules` with the current custom
revision, unique existing IDs and one operation (`enable`, `disable` or
`delete`). Validation precedes a single policy installation.

```json
{"revision":4,"uids":["1","3"],"operation":"disable"}
```
