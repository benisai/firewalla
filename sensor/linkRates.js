/*    Copyright 2021-2024 Firewalla Inc.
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

// Linux interface counters are cumulative bytes. Return bytes per second.
module.exports = function linkRates(c,p,interval) {
  return {
    rx: c.rx > p.rx ? (c.rx - p.rx) / interval : 0,
    tx: c.tx > p.tx ? (c.tx - p.tx) / interval : 0
  };
};
