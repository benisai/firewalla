# Full two-NIC installation

- The bundled installer opens the two-port wizard by default. The [fresh
  install guide](../INSTALL.md) passes the SSH context explicitly. Observation
  mode is available through `--observe`.
- The wizard checks hardware, collects WAN, LAN, gateway and management
  choices and shows one final review. Customize before approval. Package
  installation, service provisioning, policy setup and the five-minute
  safeguard run without subsequent input.
- Fresh installs enable Normal ad filtering, intrusion prevention, Active
  Protect block mode for administrator-supplied targets, periodic quality
  checks and installation of locally approved worker updates. The wizard
  supports DoH, family controls and quarantine. The LAN dashboard is on.
  WAN web access is off. Configure VPN endpoints, VLANs, IPv6, failover,
  shaping and device policy targets in Openwalla.
- Uses the existing FireRouter renderer, policy initialization, DNS command
  handlers, monitor worker, updater and safeguard. Existing installations
  retain their settings. No Encipher or Firewalla Cloud dependency.
- Local tests exercise choices, cancellation, policy formats, upgrade
  defaults, failed activation and simulated recovery. Keep live default and
  customized installs and [7G reboot tests](phase-7g-reboot.md) open.
