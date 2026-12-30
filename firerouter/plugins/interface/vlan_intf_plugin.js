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

const InterfaceBasePlugin = require('./intf_base_plugin.js');

const { execFile } = require('child-process-promise');
const pl = require('../plugin_loader.js');

class VLANInterfacePlugin extends InterfaceBasePlugin {

  static async preparePlugin() {
    await execFile("sudo", ["modprobe", "8021q"]);
  }
  
  async flush() {
    await super.flush();

    if (this.networkConfig && this.networkConfig.enabled) {
      await execFile("sudo", ["ip", "link", "set", this.name, "down"]).catch((err) => {});
      await execFile("sudo", ["ip", "link", "delete", this.name]).catch((err) => {});
    }
  }

  async createInterface() {
    const intf = this.networkConfig.intf;
    let args;
    try { args = require('./vlan').add(intf, this.name, this.networkConfig.vid); }
    catch (err) { return this.fatal(err.message); }
    await execFile("sudo", ["ip", ...args]).catch((err) => {
      this.log.debug(`Failed to create vlan interface ${this.name}`, err.message);
    });
    const intfPlugin = pl.getPluginInstance("interface", this.networkConfig.intf);
    if (intfPlugin) {
      this.subscribeChangeFrom(intfPlugin);
    } else {
      this.fatal(`Lower interface plugin not found ${this.networkConfig.intf}`);
    }
    return true;
  }

  getDefaultMTU() {
    return 1500;
  }

  async getSubIntfs() {
    return [this.networkConfig.intf];
  }

  isEthernetBasedInterface() {
    return true;
  }
}

module.exports = VLANInterfacePlugin;