/*    Copyright 2016-2021 Firewalla Inc.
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

const NUD_STATES = ['PERMANENT', 'NOARP', 'REACHABLE', 'STALE', 'DELAY', 'PROBE', 'INCOMPLETE', 'FAILED', 'NONE'];

module.exports = Base => class IPv6DiscoverySensor extends Base {
  // e.g. "2001:db8::10 dev br0 lladdr 00:00:5e:00:53:10 router used 315/315/315 probes 1 REACHABLE"
  static parseNeighbor(line) {
    const parts = line.trim().split(/\s+/);
    const after = (key) => {
      const i = parts.indexOf(key);
      return i >= 0 && i + 1 < parts.length ? parts[i + 1] : null;
    };
    const mac = after('lladdr');
    const state = parts.filter(part => NUD_STATES.includes(part)).pop() || null; // "proto <name>" may follow the state
    if (!mac || !/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(mac) || state === 'FAILED' || state === 'INCOMPLETE')
      return null;
    // seconds since last used/confirmed/updated, newer iproute2 prints no space before "probes"
    const ages = line.match(/\bused (\d+)\/(\d+)\/(\d+)/);
    return {
      ip6: parts[0], intf: after('dev'), mac: mac.toUpperCase(), state,
      confirmed: ages ? Number(ages[2]) : undefined,
      updated: ages ? Number(ages[3]) : undefined,
    };
  }

  static neighborKey(entry) {
    return `${entry.intf}|${entry.ip6}|${entry.mac}`;
  }

  // seen in the last maxAge seconds: confirmed, or updated and new since the previous scan,
  // as the kernel also updates an entry when it ages from REACHABLE to STALE
  static isRecent(entry, previousKeys, maxAge) {
    if (entry.state === 'PERMANENT')
      return true;
    if (entry.confirmed === undefined && entry.updated === undefined) // no ages, judge by state
      return ['REACHABLE', 'DELAY', 'PROBE'].includes(entry.state);
    if (entry.confirmed <= maxAge)
      return true;
    const isNew = !previousKeys || !previousKeys.has(IPv6DiscoverySensor.neighborKey(entry));
    return isNew && entry.updated <= maxAge;
  }

  // seconds since the entry was last confirmed, which only an exchange with the device on this interface
  // does; `updated` of an existing entry is no sign of the device, the kernel's own timer resets it when
  // the entry ages to STALE. The kernel creates an entry with `confirmed` 1200 s in the past until its
  // first confirmation, so for an entry new since the previous scan `updated` counts, as in isRecent()
  static seenAge(entry, previousKeys) {
    if (entry.state === 'PERMANENT')
      return 0;
    const confirmed = entry.confirmed === undefined ? Infinity : entry.confirmed;
    const isNew = previousKeys && !previousKeys.has(IPv6DiscoverySensor.neighborKey(entry));
    return isNew && entry.updated !== undefined ? Math.min(confirmed, entry.updated) : confirmed;
  }
};
