/*    Copyright 2020-2025 Firewalla Inc.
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

// TagManager's record and lookup routines without appliance dependencies.
function record(obj,uid,name,createTs=Math.floor(Date.now()/1000)) {
  return Object.assign({},obj,{uid,name,createTs});
}
function byName(tags,name,type) {
  if (!name) return null;
  for (const tag of Object.values(tags)) {
    const data=tag.o||tag;
    if ((tag.getTagType ? tag.getTagType() : data.type)==type && data.name===name) return tag;
  }
  return null;
}
module.exports={record,byName};
