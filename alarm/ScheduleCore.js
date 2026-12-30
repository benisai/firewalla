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

// Shared with the appliance scheduler. Its startup grace period is optional
// for a reconciler that checks the entire current minute on every pass.
function remaining(duration, diff, minimum=0) {
  return diff < duration - minimum ? duration - diff : 0;
}

const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const minutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3));
const exact=(o,keys)=>o && Object.getPrototypeOf(o)===Object.prototype &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));

function validate(schedule) {
  if (!exact(schedule,['zone','windows']) || typeof schedule.zone!=='string' ||
      !/^[a-zA-Z][a-zA-Z0-9_+/-]{0,63}$/.test(schedule.zone) ||
      !Array.isArray(schedule.windows) || !schedule.windows.length || schedule.windows.length>8)
    throw Error('Invalid schedule');
  const clock=new Intl.DateTimeFormat('en-US',{timeZone:schedule.zone,weekday:'short',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  for (const w of schedule.windows) {
    if (!exact(w,['mode','days','start','end']) || !['access','bedtime'].includes(w.mode) ||
        !Array.isArray(w.days) || !w.days.length || w.days.length>7 || new Set(w.days).size!==w.days.length ||
        !w.days.every(d=>Number.isInteger(d)&&d>=0&&d<=6) ||
        ![w.start,w.end].every(v=>typeof v==='string'&&time.test(v)) || w.start===w.end)
      throw Error('Invalid scheduled hours');
  }
  return clock;
}

// Compare wall-clock minutes, so both copies of a repeated hour have the same
// policy and an overnight bedtime ends at the chosen time across DST changes.
function reason(schedule,now) {
  const parts=validate(schedule).formatToParts(now);
  const part=type=>parts.find(p=>p.type===type).value;
  const today=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(part('weekday'));
  const minute=Number(part('hour'))*60+Number(part('minute'));
  let limited=false, allowed=false;
  for (const w of schedule.windows) {
    const start=minutes(w.start);
    const duration=(minutes(w.end)-start+1440)%1440;
    const day=minute<start?(today+6)%7:today;
    const active=w.days.includes(day) && remaining(duration*60,((minute-start+1440)%1440)*60)>0;
    if (w.mode==='bedtime' && active) return 'Bedtime';
    if (w.mode==='access') {
      limited=true;
      if (active) allowed=true;
    }
  }
  return limited && !allowed?'Outside access hours':null;
}

function evaluate(schedules,now,validMac) {
  if (!schedules || Object.getPrototypeOf(schedules)!==Object.prototype || Object.keys(schedules).length>512)
    throw Error('Invalid schedule list');
  const paused={};
  for (const [mac,schedule] of Object.entries(schedules)) {
    if (!validMac(mac) || mac!==mac.toUpperCase()) throw Error('Invalid schedule MAC');
    const label=reason(schedule,now);
    if (label) paused[mac]=label;
  }
  return paused;
}
module.exports={remaining,validate,reason,evaluate};
