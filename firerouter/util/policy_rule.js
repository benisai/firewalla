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

const _ = require('lodash');
const MASK_REG = "0x1ff";

// argv, never a shell string: table names are built from interface names in the network config
function _policyRuleArgs(from, iif, tableName, priority, fwmark) {
  const args = ["from", String(from || "all")];
  if (fwmark) {
    if (_.isString(fwmark) && fwmark.includes("/")) {
      const mark = Number(fwmark.split("/")[0]).toString(16);
      const mask = Number(fwmark.split("/")[1]).toString(16);
      args.push("fwmark", `0x${mark}/0x${mask}`);
    } else {
      const mark = Number(fwmark).toString(16);
      args.push("fwmark", `0x${mark}`);
    }
  }
  if (iif && iif !== "")
    args.push("iif", String(iif));
  args.push("lookup", String(tableName));
  if (priority)
    args.push("priority", String(priority));
  return args;
}

module.exports={_policyRuleArgs,MASK_REG};
