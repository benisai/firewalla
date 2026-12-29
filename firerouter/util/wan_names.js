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

const _ = require('lodash');

// the WAN names of a routing config, in every shape routing_plugin apply() reads, unfiltered. Shared so validateConfig
// and the plugin agree on which fields name a WAN
function wanNamesOfRoutingConfig(routingConfig) {
  const settings = _.get(routingConfig, "default");
  if (!settings)
    return [];
  const names = [settings.viaIntf, settings.viaIntf2];
  for (const key of ["viaIntfs", "backup.viaIntfs"]) {
    const viaIntfs = _.get(settings, key);
    if (_.isArray(viaIntfs))
      names.push(...viaIntfs);
  }
  if (_.isArray(settings.nextHops))
    names.push(...settings.nextHops.map(n => n && n.viaIntf));
  return names;
}

module.exports = {wanNamesOfRoutingConfig};
