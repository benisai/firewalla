# Phase 3C · Local outbound policies and LAN discovery

Use a fresh [Ubuntu router stage](NETWORK.md). The unprivileged FireMain process
collects observations. The privileged network service initializes the dedicated
FIREWALLA_POLICY chain before starting dnsmasq. No LAN rules are enabled by installing
the observation services alone. The policy loader reads only a root-managed
file. Redis, DHCP hostnames and HTTP requests cannot submit rules.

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

Reload requires a file. An empty array clears local rules. Validation or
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
