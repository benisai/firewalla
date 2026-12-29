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

// Shared time buckets and device-relative traffic calculations.
function toInt(n){ return Math.floor(Number(n)) }

class Intervals {
  getIntervalTick(ts, interval) {
    let i = toInt(interval);
    return toInt(ts / i) * i;
  }

  getLargerIntervalTick(ts, interval) {
    let i = toInt(interval);
    return toInt(ts / i) * i + i;
  }

  // Find all the tick points in this range
  getTicks(begin, end, interval) {
    let x = this.getLargerIntervalTick(begin, interval);
    let y = this.getIntervalTick(end, interval);

    let ticks = [];
    for(let i = x; i <= y; i += interval) {
      ticks.push(i);
    }

    return ticks;
  }
}

function addTraffic(t,fd,ob,rb) {
  t.upload += (fd === "out" ? rb : ob);
  t.download += (fd === "out" ? ob : rb);
}

function mergeTraffic(targetFlow, flow) {
  targetFlow.download += flow.download;
  targetFlow.upload += flow.upload;
}

function getDownloadTraffic(flow) {
  if(flow.lh === flow.sh) {
    return flow.rb;
  } else {
    return flow.ob;
  }
}

function getUploadTraffic(flow) {
  if(flow.lh === flow.sh) {
    return flow.ob;
  } else {
    return flow.rb;
  }
}

module.exports = {Intervals,mergeTraffic,addTraffic,getDownloadTraffic,getUploadTraffic};
