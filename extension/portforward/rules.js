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

const {Rule}=require('../../net2/Iptables');

function base({protocol,extIP,dstSet,dport,operation}) {
  const baseRule = new Rule('nat')
  if (protocol) baseRule.pro(protocol);
  if (extIP) baseRule.dst(extIP);
  if (dstSet) baseRule.set(dstSet, 'dst');
  if (dport) baseRule.dport(dport);
  baseRule.opr(operation);
  return baseRule;
}

function forward(rule,toIP,toPort) {
  return rule.dnat(toIP+':'+toPort);
}

module.exports={base,forward};
