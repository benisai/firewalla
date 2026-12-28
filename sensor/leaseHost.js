/*    Copyright 2019-2021 Firewalla Inc.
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
const ip = require('ip');

module.exports = function leaseHost(host) {
  const action = host.action;
  if (action == 'del') return;
  let hostInfo = {
      mac: host.mac,
      bname: host.hostname,
      from: "dnsmasq.dhcp.lease"
  };
  if (ip.isV4Format(host.ip)) {
      hostInfo.ipv4 = host.ip;
      hostInfo.ipv4Addr = host.ip;
  } else if (ip.isV6Format(host.ip)) {
      hostInfo.ipv6Addr = host.ip
  } else {
      return;
  }
  return hostInfo;
};
