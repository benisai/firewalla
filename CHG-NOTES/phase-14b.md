# 14B — Local network time service and optional LAN time synchronization enforcement

Under Network → LAN services, choose a LAN and upstream NTP server. Enable Network time, then refresh until synchronized. Redirection is a separate choice. It follows Firewalla’s UDP 123 rule on the selected IPv4 LAN, with a health check every ten seconds. Existing connections can outlive a change. IPv6 and encrypted time are outside this control.

Uses Ubuntu chronyd in -x mode on the LAN gateway, leaving the host clock owner unchanged. If chrony is absent, review the changes proposed by sudo apt install chrony first. Ubuntu can replace the host time daemon. Openwalla does not force that replacement. Disable a service before editing its VLAN.

Live check — upstream tracking, LAN replies, redirect loss and recovery, WAN isolation and reboot.
