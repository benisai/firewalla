# Phase 6A — Ubuntu compatibility

Both PlatformLoader modules select the same Ubuntu profile when FIREWALLA_STANDALONE=1.
The local Firewalla export exposes path and process helpers before appliance initialization.
The appliance and standalone SysManager paths share 24 methods in net2/InterfaceView.js.
FireMain refreshes the interface indexes from FireRouter on each observation. Only configured
LAN interfaces participate in discovery. Redis snapshots now include the platform name.

The five services share loopback settings through standalone/runtime.js. No Firewalla cloud
token, pairing, appliance configuration fetch or cloud check-in is required for startup.
The installer still downloads dependencies. Enabled quality probes, requested speed tests
and DNS forwarding can use external networks.

## Installation

Use --foundation on an existing managed Ubuntu installation. This restarts FireRouter,
FireMain, FireApi, monitor and speed workers, ending dashboard sessions. It leaves the
routing service, firewall, Zeek, WebUI access settings and stored data in place.
The installer checks a fresh Ubuntu snapshot, API authentication and service state.
Failed startup checks restore the previous files and restart the workers.

## Verification

86 packaged tests passed, including Chrome and five service entry points with a loopback
Redis stub and a TCP connection guard. A temporary copy of the previous bundle passed
a simulated upgrade and forced API failure rollback. The simulation used mocked service
commands. Live Ubuntu reboot, network namespace checks and appliance boot remain unverified.
