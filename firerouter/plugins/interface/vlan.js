/*    Copyright 2019-2026 Firewalla Inc.
 *
 *    This program is free software: you can redistribute it and/or modify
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

const {toBoundedInt,isValidIntfName}=require('../../util/validation');
function add(intf,name,id,alias) {
  const vid=toBoundedInt(id,1,4094);
  if (!vid || !isValidIntfName(intf) || !isValidIntfName(name) || name===intf)
    throw Error('Invalid VLAN interface or ID');
  return ['link','add','link',intf,'name',name,...(alias?['alias',alias]:[]),
    'type','vlan','id',String(vid),'protocol','802.1Q'];
}
module.exports={add};
