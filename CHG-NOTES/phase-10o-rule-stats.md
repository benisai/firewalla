# Phase 10O — Persistent rule statistics

Fresh installs include the collector. On a configured Ubuntu router, run
`sudo bash install-firewalla-ubuntu.sh --rule-stats` with the new installer.
Sign back in and allow one schedule cycle for existing rules to acquire tags.
Earlier traffic cannot be reconstructed.

## What changed

- Rules and Geo-Blocking share packet badges, last observed hit time, byte
  totals, sample details and confirmed resets. Counts cover custom block
  and allow decisions across devices, groups and firewall geography.
- The standalone collector and Firewalla's RuleStatsPlugin use the same
  RuleStat accumulator. The policy compiler tags the deciding iptables
  matches. The collector groups expanded destinations, members, protocols
  and mirrored IPv6 port matches under a stable rule identity.
- The existing schedule timer reads counters each minute. Policy updates
  sample around replacements under the policy lock. One local Redis SET
  writes totals and counter baselines together at
  `firewalla:standalone:rule-stats`. Each IPv4 installation has a fresh
  generation. Redis persistence settings govern durability. The most recent
  unsampled packets can be lost during a rebuild or restart.
- Following Firewalla's ACL audit format, rate-limited IPv4 LOG matches
  supply optional endpoint, protocol and port samples. The local kernel
  journal can contain packet header metadata including IP and MAC addresses.
  The collector retains only the latest parsed tuple per rule in Redis.
  Journal retention is separate from statistics resets. If logging is
  unsupported, policy installation retries with counters only.
- The reset API requires an authenticated session and a current revision.
  It advances saved baselines without flushing any firewall rules. See
  [dashboard documentation](../standalone/DASHBOARD.md#rule-statistics).

## Verification

Automated checks exercise rule expansion, counter generations, sample
parsing, Redis save and restart, permission checks, resets and the browser
workflow. The installer checks tagged rules inside its isolated namespace.

Pending on Ubuntu: compare `sudo iptables -nvxL FIREWALLA_POLICY` with
an isolated test client's rule after a minute. Check the badge, sample
availability, pause/resume, reset and reboot. For dual-stack installations,
also compare mirrored port rules with `sudo ip6tables -nvxL FW6_POLICY`.
