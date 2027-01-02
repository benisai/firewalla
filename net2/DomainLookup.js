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

// DomainBlock's bounded A lookup, shared with the Ubuntu policy worker.
function resolve4WithTimeout(lookup,domain,timeout,failure=[]) {
  return new Promise(resolve=>{
    const timer=setTimeout(()=>resolve(failure),timeout);
    Promise.resolve().then(()=>lookup(domain)).then(resolve,()=>resolve(failure))
      .finally(()=>clearTimeout(timer));
  });
}
// DomainBlock's parallel AAAA lookup. A negative DNS answer is distinct
// from a transport error so a timeout never clears a saved block.
function resolve6WithTimeout(lookup,domain,timeout) {
  return resolve4WithTimeout(async name=>{
    try { return await lookup(name); }
    catch (err) {
      if (['ENODATA','ENOTFOUND'].includes(err.code)) return [];
      throw err;
    }
  },domain,timeout,null);
}
module.exports={resolve4WithTimeout,resolve6WithTimeout};
