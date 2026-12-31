/*    Copyright 2016 - 2021 Firewalla Inc
 *
 *    This program is free software: you can redistribute it and/or  modify
 *    it under the terms of the GNU Affero General Public License, version 3,
 *    as published by the Free Software Foundation.
 *
 *    This program is distributed in the hope that it will be useful,
 *    but WITHOUT ANY WARRANTY; without even the implied warranty of
 *    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *    GNU Affero General Public License for more details.
 *
 *    You should have received a copy of the GNU Affero General Public License
 *    along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

'use strict';

function convertPlainTextToJson(content) {
  let addresses = [];
  let dns = []
  const peers = [];
  const config = {};
  const lines = content.split("\n").map(line => line.trim());
  let peer = null;
  let currentSection = null;
  for (const line of lines) {
    const section = line.toLowerCase();
    if (section === "[interface]" || section === "[peer]") {
      if (section === "[peer]") {
        // use 20 seconds as default persistentKeepalive value
        peer = {persistentKeepalive: 20};
        peers.push(peer);
      }
      currentSection = section;
      continue;
    }
    if (!line.includes('='))
      continue;
    const key = line.substring(0, line.indexOf('=')).trim().toLowerCase();
    const value = line.substring(line.indexOf('=') + 1).trim();
    switch (currentSection) {
      case "[interface]": {
        if (key === "address")
          addresses = addresses.concat(value.split(',').map(v => v.trim()));
        if (key === "privatekey")
          config.privateKey = value;
        if (key === "dns")
          dns = dns.concat(value.split(',').map(v => v.trim())).filter(v => v != '');
        if (key === "mtu")
          config.mtu = value;
        break;
      }
      case "[peer]": {
        if (key === "publickey")
          peer.publicKey = value;
        if (key === "endpoint")
          peer.endpoint = value;
        if (key === "allowedips")
          peer.allowedIPs = value.split(',').map(v => v.trim());
        if (key === "presharedkey")
          peer.presharedKey = value;
        if (key === "persistentkeepalive")
          peer.persistentKeepalive = value;
        break;
      }
      default:
    }
  }
  config.addresses = addresses;
  config.dns = dns;
  config.peers = peers;
  return config;
}

function recent(peer,handshakeTimestamp) {
  // consider as connected if latest handshake happens no more than (120 + 2 x persistentKeepalive) seconds ago
  // 120 seconds is wireguard's REKEY_AFTER_TIME: https://github.com/WireGuard/wireguard-monolithic-historical/blob/master/src/messages.h#L45
  if (peer && Date.now() / 1000 < Number(handshakeTimestamp) + 120 + Number(peer.persistentKeepalive) * 2)
    return true;
  return false;
}
module.exports={convertPlainTextToJson,recent};
