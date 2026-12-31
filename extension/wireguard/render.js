/*    Copyright 2019-2026 Firewalla Inc.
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
module.exports=function render(config,peers) {
  const entries = ["[Interface]"];
  entries.push(`PrivateKey = ${config.privateKey}`);
  if (config.listenPort)
    entries.push(`ListenPort = ${config.listenPort}`);
  entries.push('\n');
  for (const peer of peers) {
    entries.push("[Peer]");
    entries.push(`PublicKey = ${peer.publicKey}`);
    if (peer.presharedKey) {
      entries.push(`PresharedKey = ${peer.presharedKey}`);
    }
    if (peer.endpoint)
      entries.push(`Endpoint = ${peer.endpoint}`);
    if (peer.allowedIPs && peer.allowedIPs.length !== 0)
      entries.push(`AllowedIPs = ${peer.allowedIPs.join(", ")}`);
    if (peer.persistentKeepalive)
      entries.push(`PersistentKeepalive = ${peer.persistentKeepalive}`);
    entries.push('\n');
  }
  return entries.join('\n');
};
