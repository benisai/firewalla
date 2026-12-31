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
const {Address6}=require('ip-address');

module.exports=function subPrefix(parentPrefix,subId) {
  const length=Number(parentPrefix.split('/')[1]);
  if (length>64 || !Number.isSafeInteger(subId) || subId<0 || subId>=2**(64-length)) return null;
  const prefixAddr6 = new Address6(parentPrefix);
  const subIdHex = Number(subId).toString(16);
  const subIdAddr6 = new Address6(`0000:0000:0000:${subIdHex}::/64`);
  const subPrefix = Address6.fromBigInteger(prefixAddr6.bigInteger().add(subIdAddr6.bigInteger()));
  return `${subPrefix.correctForm()}/64`;
};
