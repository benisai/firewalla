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
const validDomainRegex = /^[a-zA-Z0-9-_.]+$/
function isDomainValid(domain) {
  if (!domain || typeof domain !== 'string' && !(domain instanceof String))
    return false;
  return validDomainRegex.test(domain);
}

// the local domain suffix, which is interpolated into a dnsmasq directive. On top of the
// character set, dnsmasq's own parser rejects a label longer than 63 or a name longer than
// 253, and a config it rejects stops the DNS service from starting at all
function isLocalDomainSuffixValid(suffix) {
  if (!isDomainValid(suffix) || suffix.length > 253)
    return false;
  return suffix.split(".").every(label => label.length >= 1 && label.length <= 63);
}

// names only the user may publish for a device: localhost, and fire.walla, the box's own name.
// Takes a canonicalized alias
function isReservedLocalHostname(alias) {
  return alias.split(".")[0] === "localhost" || alias === "fire.walla" || alias.endsWith(".fire.walla");
}

module.exports = {isDomainValid,isLocalDomainSuffixValid,isReservedLocalHostname};
