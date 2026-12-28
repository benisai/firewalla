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

const _ = require('lodash');

function getPreferredName(hostObject) {
  if (!hostObject) {
    return null
  }

  if (hostObject.name) {
    return hostObject.name // always use user customized name first
  }

  return getPreferredBName(hostObject);
}

// priority list of names on App (legacy) goes:
// hostname, name, bname, bonjourName, dhcpName
//
// we should be avoiding setting anything used here as 'Unknown' (for easier checking)
// except on serializing to JSON before returning to App

function getPreferredBName(hostObject) {

  if (!hostObject) {
    return null;
  }

  if (hostObject.cloudName) {
    return hostObject.cloudName
  }

  let detectName
  let modelName
  if (hostObject.detect) {
    let detect = hostObject.detect
    if (_.isString(detect)) try {
      detect = JSON.parse(detect)
    } catch(err) { }

    detectName = _.get(detect, 'cloud.name') || _.get(detect, 'bonjour.name')
    if (detectName)
      return detectName
    else
      detectName = detect.name

    modelName = detect.model
  }

  const name = hostObject.dhcpName
    || hostObject['dnsmasq.dhcp.leaseName']
    || hostObject.bonjourName
    || hostObject.sambaName
    // hostname doesn't seem to be assigned anywhere, on App, this actually has the highest priority
    || hostObject.hostname
    || hostObject.nbtName
    // below 2 mostly from user-agent now
    || detectName
    || modelName
    || hostObject.modelName // from SSDP

  if (name) return name

  if (hostObject.macVendor != null && hostObject.macVendor !== 'Unknown') {
    return hostObject.macVendor
  }

  // all of the clients we have show IP together with name, this doesn't make sense anymore
  // if (hostObject.ipv4Addr)
  //   return hostObject.ipv4Addr

  // if (hostObject.ipv6Addr) {
  //   let v6Addrs = hostObject.ipv6Addr || [];
  //   if (_.isString(v6Addrs)) {
  //     try {
  //       v6Addrs = JSON.parse(v6Addrs);
  //     } catch (err) { }
  //   }
  //   return v6Addrs[0]
  // }

  return undefined;
}

module.exports = {getPreferredName, getPreferredBName};
