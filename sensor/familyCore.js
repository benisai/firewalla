/*    Copyright 2016 - 2020 Firewalla Inc.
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

const {deviceState}=require('./adblockCore');
const featureName='safe_search';

function getMappingKey(type, value) {
  switch(type) {
  case "youtube":
    switch(value) {
      case "on":
      case "strict":
        return "youtube_strict";
      case "moderate":
        return "youtube_moderate";
      default:
        return null;
    }
  default:
    return type;
  }
}

function generateCnameEntry(safeDomain, targetDomains) {
  // One entry per domain to avoid lines exceeding dnsmasq's read buffer.
  return targetDomains.map(domain => `cname=${domain},${safeDomain}$${featureName}`);
}

function setDevice(settings,mac,policy) {
  const state=deviceState(policy);
  if (state!==undefined) settings[mac]=state;
}
module.exports={getMappingKey,generateCnameEntry,setDevice};
