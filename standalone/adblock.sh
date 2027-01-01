#!/bin/bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset NODE_OPTIONS NODE_PATH
umask 022
[[ $EUID == 0 ]] || { echo 'Run with sudo' >&2; exit 1; }
if [[ ${1:-} == update && -f /etc/firewalla/adblock/ipsum.enabled ]]; then
  python3 -IB /opt/firewalla/standalone/full-install.py refresh || echo 'IPsum refresh unavailable' >&2
fi
case "${1:-}" in
  doh)
    [[ $# == 2 ]] || exit 1
    exec flock -w 15 /etc/firewalla/adblock/update.lock /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/doh.js set "$2" ;;
  pause|resume|refresh|unsubscribe)
    [[ $# == 2 ]] || exit 1
    exec flock -w 15 /etc/firewalla/adblock/update.lock /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/adblock.js "$@" ;;
  subscribe|add|remove|decide)
    [[ $# == 3 ]] || exit 1
    exec flock -w 15 /etc/firewalla/adblock/update.lock /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/adblock.js "$@" ;;
  family|safeSearch|family-refresh|devices|device|default|protect|encrypted)
    export NODE_PATH=/opt/firewalla/firerouter/node_modules
    exec flock -w 15 /run/firewalla-dns.lock /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/dns-policy.js "$@" ;;
esac
[[ $# == 1 ]] || { echo 'Usage: sudo /opt/firewalla/standalone/adblock.sh enable|subscriptions|local|disable|apply|update|status|devices|device MAC on/off/inherit|default/protect/encrypted on/off' >&2; exit 1; }
exec flock -w 15 /etc/firewalla/adblock/update.lock /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/adblock.js "$1"
