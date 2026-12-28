/*    Copyright 2016-2021 Firewalla Inc.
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

const MAX_DAILY_MANUAL_TESTS = 48;
const isObject = value => value !== null && ['object','function'].includes(typeof value);

function convertServer(server) {
  if (!isObject(server))
    return null;
  return {
    location: server.name,
    country: server.country,
    sponsor: server.sponsor,
    id: server.id,
    host: server.host
  }
}

function convertTestResult(result) {
  if (!isObject(result))
    return null;
  const userInfo = result.user_info;
  const serverInfo = result.servers && result.servers[0];
  const r = {
    timestamp: result.timestamp,
    client: {
      publicIp: userInfo && userInfo.IP,
      isp: userInfo && userInfo.Isp
    },
    server: convertServer(serverInfo),
    result: {
      upload: serverInfo && serverInfo.ul_speed,
      download: serverInfo && serverInfo.dl_speed,
      latency: serverInfo && serverInfo.latency
    }
  };
  if (serverInfo && serverInfo.hasOwnProperty("jitter"))
    r.result["jitter"] = serverInfo.jitter;
  if (serverInfo && serverInfo.hasOwnProperty("ploss"))
    r.result["ploss"] = serverInfo.ploss;
  if (serverInfo && serverInfo.hasOwnProperty("dl_mbytes"))
    r.result["dlMbytes"] = serverInfo["dl_mbytes"];
  if (serverInfo && serverInfo.hasOwnProperty("ul_mbytes"))
    r.result["ulMbytes"] = serverInfo["ul_mbytes"];
  return r;
}

function parseResults(rows) {
  return (rows || []).map(row=>{
    try { return JSON.parse(row); }
    catch { return null; }
  }).filter(row=>row !== null);
}

module.exports = {MAX_DAILY_MANUAL_TESTS,convertServer,convertTestResult,parseResults};
