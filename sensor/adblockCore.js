/*    Copyright 2016-2023 Firewalla Inc.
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

// Policy and filter publication shared with the offline DNS backend.
const fs = require('node:fs/promises');
const RELOAD_INTERVAL = 3600 * 24 * 1000;

// Shared with AdblockStats.recordHit. Ignore unrelated blocks and pre-reset events.
function hitCount(record,resetTs=0) {
  if (!record || record.ac !== 'block' || record.reason !== 'adblock') return 0;
  const ts = Number(record._ts || record.ts || 0);
  if (!Number.isFinite(ts) || ts <= resetTs) return 0;
  return Math.floor(Number(record.ct) || 1);
}

function systemEnabled(policy) {
  return policy === true;
}

// AdblockPlugin uses false for inheritance and null for an explicit exemption.
function deviceState(policy) {
  if (policy === true) return 1;
  if (policy === false) return 0;
  if (policy === null) return -1;
}

function deviceAction(state) {
  if (state == 1) return 'on';
  if (state == -1) return 'off';
  return 'inherit';
}

function selectLists(adlist, configObj) {
  const result = {};
  if (configObj == undefined) {
    for (const key in adlist) {
      const value = adlist[key];
      if (value.default && value.default == true) result[key] = "on";
      else result[key] = "off";
    }
  } else {
    for (const key in configObj) {
      if (Object.hasOwn(adlist,key)) result[key] = configObj[key]
    }
  }
  return result;
}

function enabledLists(config) {
  return Object.keys(config || {}).filter(key => config[key] === 'on');
}

// Only replace the live file after the writer and its checks succeed.
async function publish(file, write) {
  const tmp = file + '.tmp';
  try {
    await write(tmp);
    await fs.access(tmp);
    await fs.rename(tmp,file);
  } catch (err) {
    await fs.unlink(tmp).catch(()=>{});
    throw err;
  }
}

module.exports = {hitCount,deviceState,deviceAction,systemEnabled,selectLists,enabledLists,publish,RELOAD_INTERVAL};
