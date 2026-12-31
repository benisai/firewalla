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
const {Address4, Address6}=require('ip-address');

// Generate a hosts file without loading the appliance host manager.
module.exports=function hostsFileEntries(addrs,aliases,ipv6Addr,suffix,localDomains=[],canonicalize=s=>s) {
  const entries = [];
  for (const { ip, iface } of addrs) {
    const suffixes = unique((iface.searchDomains || []).concat([suffix]).concat(localDomains).map(s => canonicalize(s.replace(/\s+/g, "."))));
    for (const domain of suffixes) {
      for (const alias of aliases) {
        const fqdn = `${alias}.${domain}`;
        if (new Address4(ip).isValid())
          entries.push(`${ip} ${fqdn}`);
        // No entry at all for a family the device has no address in. :: would be an address
        // RFC 4291 says must never be assigned to a node, and a client that picks it connects
        // to itself. The NODATA answer this leaves behind comes from the dnsmasq build that
        // treats a name defined in a hosts file as authoritative for every family
        // (dnsmasq_internal#137); an older build forwards the query upstream instead.
        if (Array.isArray(ipv6Addr)) {
          for (const addr of ipv6Addr) {
            const addr6 = new Address6(addr);
            if (addr6.isValid() && !addr6.isLinkLocal())
              entries.push(`${addr} ${fqdn}`);
          }
        }
      }
    }
  }
  // the IPv6 lines repeat for every address that shares a name
  return unique(entries);
};
const unique=items=>[...new Set(items)];
