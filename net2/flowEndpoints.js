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

const stats = require('./flowStats');

// Shared with the standalone Zeek reader. Keep the appliance direction convention.
module.exports = function flowEndpoints(flow, f = {}) {
  f.protocol = flow.pr;

  try {
    if(flow.lh === flow.sh) {
      f.port = Number(flow.dp);
      f.devicePort = Number(flow.sp[0]);
    } else {
      f.port = Number(flow.sp[0]);
      f.devicePort = Number(flow.dp);
    }
  } catch(err) {
  }

  if(flow.lh === flow.sh) {
    f.ip = flow.dh;
    f.deviceIP = flow.sh;
  } else {
    f.ip = flow.sh;
    f.deviceIP = flow.dh;
  }
  f.upload = stats.getUploadTraffic(flow);
  f.download = stats.getDownloadTraffic(flow);
  return f;
};
