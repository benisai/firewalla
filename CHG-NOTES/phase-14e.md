# 14E — Guest captive portal with expiring access

Pilot on one dedicated routed DHCP VLAN under Network → LAN services → Guest portal. Enable AP client isolation separately. Open any HTTP page or the guest gateway on port 8890. The Firewalla layout and login form offer a local click-through with a single-use token. HTTPS is never intercepted. Acceptance is renewable and is not proof of identity.

The unprivileged HTTP worker sends the peer address to the local helper. Following the original captive portal, the helper checks the interface neighbor MAC and also requires a matching current DHCP lease. The kernel grants primary WAN forwarding only until the earlier of lease expiry or the chosen duration. Normal firewall policy still applies. IPv6 forwarding and cross-network forwarding stay closed. Reboot or reconfiguration clears sessions. Stopping the web worker leaves the forwarding guard in place. Disable the feature in the dashboard to return the VLAN to normal routing.

Firewalla AP controller functions for SSID profiles, station events, AP and switch exemptions, roaming and deauthorization sync are outside this VLAN pilot. The portal does not require an AP controller or Encipher.

Live check — HTTP sign-in, timed disconnect, MAC mismatch, guest isolation, worker outage and cold boot before admitting guests.
