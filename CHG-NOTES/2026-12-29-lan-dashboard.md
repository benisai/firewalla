# Dashboard on the LAN gateway

- Added --lan-web for active hardened routers. Interactive setup includes LAN HTTP and checks the listener during the trial.
- The listener binds to the confirmed IPv4 LAN gateway on TCP 80. The firewall rule uses the LAN port, subnet and gateway. FireApi and Redis remain on loopback.
- The existing administrator key works through a separate LAN cookie. HTTP is unencrypted. Retain SSH for untrusted networks.
- 81 local tests passed. Ubuntu service startup, external LAN and WAN checks and reboot remain pending. See [access and removal instructions](../standalone/DASHBOARD.md#lan-access).
