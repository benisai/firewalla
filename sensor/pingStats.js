/*    Copyright 2016-2025 Firewalla Inc.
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

function replies(stdout) {
  const data = [];
  for (const line of (stdout || "").split("\n")) {
    const m = !line.includes("DUP!") && line.match(/time=([\d.]+)/);
    if (m) data.push(parseFloat(m[1]));
  }
  return data;
}

function getMeanMdev(flist) {
    if (flist.length === 0 ) return [0,0];
    const mean = flist.reduce((sum,x) => sum+x, 0)/flist.length;
    const variance = flist.reduce( (variance,curr) => variance + (curr - mean)*(curr - mean),0 )/flist.length;
    const mdev = Math.sqrt(variance);
    return [ mean, mdev ];
  }

function dnsArgs(target,name,timeout,bindIP) {
  return [`@${target}`, ...(bindIP ? ['-b',bindIP] : []), '+tries=1', `+timeout=${timeout}`, name];
}

function dnsTime(stdout) {
  const m = (stdout || '').match(/Query time: (\d+)/);
  return m ? Number(m[1]) : null;
}

module.exports = {replies,getMeanMdev,dnsArgs,dnsTime};
