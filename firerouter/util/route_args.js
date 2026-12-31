/*    Copyright 2019-2026 Firewalla Inc.
 *
 *    This program is free software: you can redistribute it and/or modify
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

module.exports = function routeArgs(dest, gateway, intf, tableName, preference, af = 4, replace = false, type = "unicast") {
  dest = dest || "default";
  // pass argv explicitly, dest/gateway/intf/tableName come from network config and must not reach a shell
  const args = ["ip", `-${af}`, "route", replace ? 'replace' : 'add', type, String(dest)];
  tableName = tableName || "main";
  if (intf) {
    if (gateway) {
      args.push("via", String(gateway), "dev", String(intf));
    } else {
      args.push("dev", String(intf));
    }
  }
  args.push("table", String(tableName));
  if (preference)
    args.push("preference", String(preference));
  return args;
};
