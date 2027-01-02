# 16D — Add optional local HTTPS, management source restrictions, secure session handling and a tested recovery path. Keep HTTP available for existing lab setups.

Existing lab HTTP stays unchanged until you switch. On a confirmed Phase 15 router install `sudo bash install-firewalla-ubuntu.sh --phase16` first. Keep SSH or console access while testing.

1. Run `sudo bash install-firewalla-ubuntu.sh --management-https 10.10.0.0/24`. Substitute a canonical subnet inside your primary LAN or a trusted LAN workstation address with /32. WAN HTTP turns off, including its boot preference. SSH rules stay unchanged.
2. Open `https://10.10.0.1/dashboard/` using your LAN gateway IP. Verify the self-signed certificate fingerprint against the console before entering credentials. To check it again run `sudo openssl x509 -in /etc/firewalla/management/dashboard.crt -noout -fingerprint -sha256`. Repeat the setup before one year to rotate the certificate and verify the new fingerprint.
3. Run `sudo bash install-firewalla-ubuntu.sh --security`. Test a permitted and an excluded client. The existing proxy and input guard both enforce the source. Only the LAN proxy receives TLS credentials. HTTPS sessions use a separate Secure, HttpOnly, SameSite=Strict host cookie. The API stays on loopback. Switching restarts it and requires sign-in again.
4. From console or SSH run `sudo bash install-firewalla-ubuntu.sh --management-recover` to remove the certificate and restore plain HTTP for the primary LAN. WAN access stays off. Use only on a trusted LAN. Both commands require the confirmed router and installed web units. A caught startup failure attempts to restore the previous configuration.

Tests cover local TLS, source and origin checks, session isolation and simulated service rollback and recovery. No external CA or Firewalla cloud is involved.

Live check — HTTPS activation, allowed and excluded clients, session invalidation, reboot and console recovery on Ubuntu.
