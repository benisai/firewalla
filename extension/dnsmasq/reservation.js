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

function hostLine(mac, iface, reservedIp) {
  return `${mac},tag:${iface.endsWith(":0") ? iface.substring(0, iface.length - 2) : iface},${reservedIp}`;
}

function leaseHeldByOtherMac(mac, ips, leases) {
  return ips.some(ip => (leases[ip] || []).some(column => column[1].toUpperCase() !== mac.toUpperCase()))
}

module.exports={hostLine,leaseHeldByOtherMac};
