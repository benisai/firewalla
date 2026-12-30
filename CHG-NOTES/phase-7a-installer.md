# Phase 7A — Clean Ubuntu installer and dependency audit

## Result

Use the packaged [installer](../install-firewalla-ubuntu.sh) on a dedicated two-port
Ubuntu Server amd64 machine. The interactive profile installs the application
through 6Z. An invocation without flags keeps routing off. The stage contains
FireRouter, so no second checkout or separate FireMain repository is required.

```bash
bash install-firewalla-ubuntu.sh --preflight
sudo bash install-firewalla-ubuntu.sh --interactive "${SSH_CONNECTION:-}"
# After the 300-second trial finishes
sudo bash install-firewalla-ubuntu.sh --audit
```

Save the administrator key at first install. Keep console access and use an isolated
LAN with no competing DHCP server. Test a fresh SSH login, a client lease, DNS,
internet and the LAN dashboard during the countdown. A reboot while the checkpoint
exists requests network recovery. Losing SSH alone allows a healthy trial to commit.

## Gaps corrected

- The wizard formerly left native DNS to a separate upgrade. It now builds the pinned Firewalla fork, installs the native systemd service, verifies the local ACL resolver and requires fresh audit data. Ubuntu dnsmasq continues to handle DHCP and the base DNS service.
- DoH download or configuration failure previously allowed an incomplete installation. The wizard now requires all three provider profiles before creating the network checkpoint. No provider is selected automatically.
- The installer checks more payload assets, executable permissions and the FireRouter dependency link. The runtime checks dependency origins and loads the optional helpers, including those launched without NODE_PATH.
- The wizard checks the resolver, listener conflicts, required tools, optional kernel module packaging, time matching and queue support. A failed mandatory check stops setup or triggers network rollback. Packages, the key and base services can remain after a failure.
- The trial checks the service inventory, DNS redirection, firewall and NAT hooks, Zeek interface and freshness, native DNS audit freshness and API authentication before and after the countdown. Routing and hardening must be enabled before it removes the checkpoint.

## Coverage and defaults

| Phases | Installed by interactive setup | Initial behavior |
| --- | --- | --- |
| 1–3 | Private Node, Redis, FireRouter, FireMain, FireApi, LAN DHCP, DNS, NAT and local authentication | User-selected interfaces and private /24 gateway, DHCP .100–.249 |
| 4 | Zeek, SQLite flow history, monitor and speed workers, ping, dig and iperf3 | Passive LAN capture, active tests on request or configured schedules |
| 5 | Host and IPv6 guards, device socket, approvals, quarantine, LAN and WAN dashboard units, boot recovery | LAN HTTP on port 80, WAN dashboard and automatic quarantine off |
| 6A–6D | Ubuntu platform, router renderers, original host records, device discovery and flow processing | Local state and loopback services |
| 6E–6M | Native DNS, isolated ACL Redis, DNS Logs, ad controls, subscriptions, DoH, family protection and bypass controls | Filtering, subscriptions and DoH require user selection |
| 6N–6R | Schedule timer, groups, custom rules, local application catalog and Smart Queue | No scheduled blocks or shaping until configured |
| 6S–6W | Local alerts, encrypted backup commands, GeoIP database, quotas, identity and passive evidence | No automatic backups, region blocks or caps |
| 6X–6Z | Local threat list, outbound TCP scan detection, temporary prevention, bulk edits and policy checker | Monitor mode, empty threat list, prevention off |

## Dependency inventory

- **Host** — Ubuntu Server 22.04, 24.04, 26.04 or 26.10 amd64 with systemd, networkd, resolved, Python 3, iproute2, OpenSSL, Bash, standard Unix tools and Ubuntu Universe. The installer uses apt, debconf, Git, curl, CA certificates, tar, gzip, xz, util-linux, kmod, passwd, diffutils and procps.
- **Network and monitoring** — netplan.io, iptables and ip6tables, nftables, ipset, iproute2 with tc, dnsmasq-base, redis-server, redis-tools, iputils-ping, bind9-dnsutils, iperf3 and nmap-common for the offline MAC vendor database. When needed, the installer looks for the running kernel's linux-modules-extra package. Isolated kernel tests remain authoritative.
- **Node** — private Linux x64 v24.24.0, SHA-256 checked. Firewalla Gold dependency revision `17fb6b5903d32dec3a04b3ac0f8119ec52596c30` is fetched by Git without npm lifecycle scripts. Checked direct packages include redis 2.8.0, express 4.17.1, ip 1.1.5, ip-address 5.9.4, lodash 4.17.15, uuid 2.0.3, validator 9.4.1 and useragent 2.3.0. SQLite comes from Node. These legacy package pins remain a security review item.
- **Zeek** — zeek-8.0-core from the temporary signed openSUSE Build Service repository. The signing key is pinned. The patch release follows that repository. Ubuntu resolves its dependencies. The installer replays a local DNS capture before live startup.
- **DNS** — Firewalla dnsmasq source `5a49ad83f12e8d3610b5e2a5fb742d6f69a7fad0` with local build adaptations, build-essential, libssl-dev, libhiredis-dev, libtre-dev and pkg-config. DNSCrypt proxy comes from repository revision `010558d62108be7a023d370cb873bb6567069316`. Both downloads have SHA-256 checks.

## Cloud boundary and validation

The installer needs internet access for software downloads. The standalone entry
points bypass the original appliance initialization. Encipher, pairing and Bone
are excluded from the runtime. No Firewalla account or Firewalla Cloud service
is required. Normal DNS uses the configured upstream. Selected quality probes,
Cloudflare speed tests, external DoH providers, remote lists and family data
may contact external services. The administrator chooses those features.

Verified the published Linux Node archive, dnsmasq source, DNSCrypt binary,
Zeek key and amd64 Zeek package listings for the four installer releases.
Checked the local Gold revision. The isolated package run passed 196 tests,
including browser and Redis coverage, simulated activation failures, interrupted
trial recovery and final audit failure. The simulated 6Z upgrade also passed.
This is a compatibility and installation audit. A vulnerability review of the
legacy dependencies and firewall remains in 7B.

**Still pending under 7G** — execute the real privileged installer on Ubuntu,
confirm package resolution and kernel behavior, test a LAN client, interrupt a
trial by power cycling, and verify normal and offline reboots. The development
host ran macOS. Linux service and rollback simulations used test doubles.
