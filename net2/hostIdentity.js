/*    Copyright 2016-2026 Firewalla Inc.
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

function arpTable(data, device) {
  const table = {};
  const lines = data.toString().split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (i === 0) continue;
    const cols = lines[i].replace(/ [ ]*/g, ' ').split(' ');
    if (device && cols[5] !== device) continue;
    // flags 0x0 is an incomplete or failed entry, which can still carry the MAC of a device that has since changed IP
    if ((cols.length > 3) && (cols[0].length !== 0) && (cols[3].length !== 0) && cols[2] !== '0x0' && cols[3] !== '00:00:00:00:00:00') {
      let now = Date.now() / 1000;
      let mac = cols[3].toUpperCase();
      let ipv4 = cols[0];
      let arpData = { ipv4Addr: cols[0], mac: mac, uid: ipv4, lastActiveTimestamp: now, firstFoundTimestamp: now };
      table[mac] = arpData;
    }
  }
  return table;
}

function allIPs(ipv4Addr, ipv6Addr) {
  let list = [];
  list.push(ipv4Addr);
  if (ipv6Addr && ipv6Addr.length > 0) {
    for (let j in ipv6Addr) {
      list.push(ipv6Addr[j]);
    }
  }
  return list;
}

function activeHosts(hosts, now=Date.now()/1000) {
  const activeTimestampThreshold = now - 7 * 86400;
  return hosts.filter(host => host.o && host.o.lastActiveTimestamp > activeTimestampThreshold)
}

function idleTime(host, now) {
  return now - Number(host.lastActiveTimestamp);
}

module.exports = {arpTable,allIPs,activeHosts,idleTime};
