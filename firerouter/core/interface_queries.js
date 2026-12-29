
/*    Copyright 2019 Firewalla Inc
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

module.exports = pl => class InterfaceQueries {
  async getWANs() {
    const allInterfacePlugins = pl.getPluginInstances("interface") || {};
    const wans = {};
    await Promise.all(Object.keys(allInterfacePlugins).map(async name => {
      const plugin = allInterfacePlugins[name];
      if (plugin && plugin.isWAN()) {
        const state = await plugin.state();
        wans[name] = {config: plugin.networkConfig, state: state};
      }
    }));
    return wans;
  }

  async getLANs() {
    const allInterfacePlugins = pl.getPluginInstances("interface") || {};
    const lans = {};
    await Promise.all(Object.keys(allInterfacePlugins).map(async name => {
      const plugin = allInterfacePlugins[name];
      if (plugin && plugin.isLAN()) {
        const state = await plugin.state();
        lans[name] = {config: plugin.networkConfig, state: state};
      }
    }));
    return lans;
  }

  async getInterfaces() {
    const allInterfacePlugins = pl.getPluginInstances("interface") || {};
    const interfaces = {};
    await Promise.all(Object.keys(allInterfacePlugins).map(async name => {
      const plugin = allInterfacePlugins[name];
      if (plugin) {
        const state = await plugin.state();
        interfaces[name] = {config: plugin.networkConfig, state: state};
      }
    }));
    return interfaces;
  }

  // withState: false leaves out the state, which takes many commands
  async getInterface(intf, withState = true) {
    const plugin = pl.getPluginInstance("interface", intf);
    if (!plugin)
      return null;
    if (!withState)
      return {config: plugin.networkConfig};
    const state = await plugin.state();
    return {config: plugin.networkConfig, state: state};
  }
};
