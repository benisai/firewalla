/*    Copyright 2016 - 2020 Firewalla Inc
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

const QOS_UPLOAD_MASK = 0x3f800000;
const QOS_DOWNLOAD_MASK = 0x7f0000;
const PRIO_HIGH = 2;
const PRIO_REG = 4;
const PRIO_LOW = 6;
const DEFAULT_PRIO = PRIO_REG;
const DEFAULT_RATE_LIMIT = "200kbit";
const DEFAULT_CEIL_LIMIT = "10240mbit";
const DEFAULT_BURST_LIMIT = "15360kbit";
const DEFAULT_QUANTUM = 60000;

function limits(rateLimit) {
  const rateNum = Number(rateLimit);
  let ceilLimit;
  let burstLimit;
  let quantum;

  rateLimit = DEFAULT_RATE_LIMIT; //always use a very low default rate limit, the actual limit will be enforced by the ceil limit.
  if (Number.isNaN(rateNum) || rateNum <= 0 || rateNum > 10240) {
    ceilLimit = DEFAULT_CEIL_LIMIT;
    burstLimit = DEFAULT_BURST_LIMIT;
    quantum = DEFAULT_QUANTUM;
  } else {
    ceilLimit = `${rateNum}mbit`;
    let burst = rateNum * 1.5; // in KB
    if (burst < 15) {
      burst = 15;
    }
    burstLimit = `${burst}kbit`;

    quantum = rateNum * 150; // in bytes
    if (quantum < 3000) {
      quantum = 3000;
    } else if (quantum > 60000) {
      quantum = 60000;
    }
  }

  return {rateLimit,ceilLimit,burstLimit,quantum};
}

function classArgs(device,parent,classid,priority,rate,ceil,burst,quantum) {
  return ["class","replace","dev",device,"parent",parent,"classid",classid,"htb","prio",String(priority),
    "rate",String(rate),"ceil",String(ceil),"burst",String(burst),"cburst",String(burst),"quantum",String(quantum)];
}

module.exports={limits,classArgs,QOS_UPLOAD_MASK,QOS_DOWNLOAD_MASK,PRIO_HIGH,PRIO_REG,PRIO_LOW,
  DEFAULT_PRIO,DEFAULT_RATE_LIMIT,DEFAULT_CEIL_LIMIT,DEFAULT_QUANTUM};
