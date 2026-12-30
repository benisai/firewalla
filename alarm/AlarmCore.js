/*    Copyright 2016-2024 Firewalla Inc.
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
const Constants = require('../net2/Constants.js');

// Shared by the appliance and the standalone inbox without loading cloud services.
class AlarmCore {
  constructor(type, timestamp, device, info) {
    this.aid = 0;
    this.type = type;
    this.device = device;
    this.alarmTimestamp = new Date() / 1000;
    this.timestamp = timestamp;
    this.state = Constants.ST_INIT;

    if (info) {
      Object.assign(this, info);
    }
  }

}

// Redis returns strings while newly created alarms use numeric flags.
function sameQuarantine(current, previous) {
  return current["p.quarantine.move"] != "1" &&
    (previous["p.quarantine"] == "1") === (current["p.quarantine"] == "1");
}

module.exports = {AlarmCore, sameQuarantine};
