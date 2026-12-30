/*    Copyright 2026 Firewalla Inc.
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

const isMacAddress = require('../net2/isMacAddress');

function matchName(name,keywordTypeMap) {
  if (!name) return null
  const nameLow = name.toLowerCase()
  const greedyMatchOrderedKeys = Object.keys(keywordTypeMap).sort((a, b) => b.length - a.length)
  for (const keyword of greedyMatchOrderedKeys) {
    if (nameLow.includes(keyword))
      return keywordTypeMap[keyword]
  }

  return null
}

function isPrivateMacAddress(mac) {
    if (typeof mac!=='string' || !isMacAddress(mac))
      return false;
    const firstByte = Number(`0x${mac.substring(0, 2)}`);
    return (firstByte & 0x3) == 2;
}

// DeviceIdentificationSensor's majority vote and mixed-client router heuristic.
// Maps keep untrusted client labels separate from object prototype keys.
function userAgentDetect(results) {
  const counts={type:new Map(),brand:new Map(),model:new Map(),os:new Map()};
  for (const r of results) {
    for (const [field,map] of Object.entries(counts)) {
      let value=field==='os'?r?.os?.name:r?.device?.[field];
      if (!value || typeof value!=='string') continue;
      if (field==='type' && ['smartphone','feature phone','phablet'].includes(value)) value='phone';
      map.set(value,(map.get(value)||0)+1);
    }
  }
  if (counts.type.size>3 || counts.os.size>5) return {type:'router'};
  const detect={};
  for (const [field,map] of Object.entries(counts)) {
    if (map.size) detect[field]=[...map].sort((a,b)=>b[1]-a[1])[0][0];
  }
  return detect;
}
module.exports={matchName,isPrivateMacAddress,userAgentDetect};
