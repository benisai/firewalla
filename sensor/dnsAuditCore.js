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

const labelReasonMap = {
  "family_bypass": "bypass",
  "family_protect": "family",
  "adblock": "adblock",
  "adblock_strict_block": "adblock",
  "default_c_block": "active_protect",
  "default_c_block_high": "active_protect",
  "dns_proxy": "active_protect"
}

function fields(record,recordArr) {
  for (const param of recordArr) {
    const kv = param.split("=")
    if (kv.length != 2) continue;
    const k = kv[0]; const v = kv[1];
    if (v) {
      switch (k) {
        case "ts":
          record.ts = Number(v);
          break;
        case "mac":
          record.mac = v.toUpperCase();
          break;
        case "sh":
          record.sh = v;
          record.qt = 1;
          break;
        case "sh6":
          record.sh = v;
          record.qt = 28;
          break;
        case "dn":
          record.dn = v.toLowerCase();
          break;
        case "lbl":
          if (v && v.startsWith("policy_") && !isNaN(v.substring(7))) {
            if (!record.pid) {
              record.pid = Number(v.substring(7));
            }
          } else {
            const reason = labelReasonMap[v];
            if (reason)
              record.reason = reason;
          }
          if (v === "global_acl_high") {
            record.sec = 1;
          }
          break;
        case "pid":
          record.pid = Number(v);
          break;
        default:
      }
    }
  }
  return record;
}

function key(mac, type, dir, block) {
  return `audit:${dir=='L'?'local:':''}${block?'drop':type=='dns'?'dns':'accept'}:${mac}`
}

module.exports={fields,key};
