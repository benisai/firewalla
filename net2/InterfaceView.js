/*    Copyright 2016-2025 Firewalla Inc.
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

// Keep interface queries independent of Redis, event subscriptions and cloud startup.
module.exports = fireRouter => class InterfaceView {
  getLogicInterfaces() {
    return fireRouter.getLogicIntfNames().map(name => this.sysinfo[name]).filter(i => i); // filter null or undefined object in case this.sysinfo is reloaded halfway
  }

  getMonitoringInterfaces() {
    return fireRouter.getMonitoringIntfNames().map(name => this.sysinfo[name]).filter(i => i); // filter null or undefined object in case this.sysinfo is reloaded halfway
  }

  getInterfaces(monitoringOnly = true) {
    return monitoringOnly ? this.getMonitoringInterfaces() : this.getLogicInterfaces()
  }

  getInterface(intf) {
    return this.sysinfo && this.sysinfo[intf]
  }

  getInterfaceViaUUID(uuid) {
    const intf = this.uuidMap && this.uuidMap[uuid]
    if (_.isEmpty(intf)) return null

    const active = this.getMonitoringInterfaces().some(i => i.uuid == uuid)
    return Object.assign({}, active ? this.getInterface(intf.name) : intf, { active })
  }

  getDefaultWanInterface() {
    const wanIntf = fireRouter.getDefaultWanIntfName();
    return wanIntf && this.getInterface(wanIntf);
  }

  getPrimaryWanInterface() {
    const primaryWanIntf = fireRouter.getPrimaryWanIntfName();
    return primaryWanIntf && this.getInterface(primaryWanIntf);
  }

  getWanType() {
    return fireRouter.getWanType();
  }

  getWanInterfaces() {
    return this.getInterfaces(false).filter(iface => (fireRouter.getWanIntfNames() || []).includes(iface.name));
  }

  myWanIps(connected) {
    const wanIntfs = fireRouter.getWanIntfNames() || [];
    const wanIp4 = new Set()
    const wanIp6 = new Set()
    for (const wanIntf of wanIntfs) {
      const intf = this.getInterface(wanIntf);
      if (intf) {
        if (connected !== undefined && connected !== null) {
          if (intf.ready != connected) continue
        }

        !_.isEmpty(intf.ip4_addresses) && intf.ip4_addresses.forEach(ip => wanIp4.add(ip));
        !_.isEmpty(intf.ip6_addresses) && intf.ip6_addresses.forEach(ip => wanIp6.add(ip));
      }
    }
    return { v4: Array.from(wanIp4), v6: Array.from(wanIp6) }
  }

  myDefaultWanIp() {
    const wanIntf = fireRouter.getDefaultWanIntfName();
    if (wanIntf)
      return this.myIp(wanIntf);
    return null;
  }

  myDefaultWanIp6() {
    const wanIntf = fireRouter.getDefaultWanIntfName();
    if (wanIntf)
      return this.myIp6(wanIntf);
    return null;
  }

  myGateways(fam = 4) {
    const wanIntfs = fireRouter.getWanIntfNames();
    return wanIntfs.reduce((acc,wanIntf) => {
      const gw =
        fam == 4 ? this.myGateway(wanIntf) :
        fam == 6 ? this.myGateway6(wanIntf) : null
      if (gw) acc.push(gw);
      return acc;
    },[]);
  }

  myDefaultGateway() {
    const wanIntf = fireRouter.getDefaultWanIntfName();
    if (wanIntf)
      return this.myGateway(wanIntf);
    return null;
  }

  myDefaultGateway6() {
    const wanIntf = fireRouter.getDefaultWanIntfName();
    if (wanIntf)
      return this.myGateway6(wanIntf);
    return null;
  }

  myIp(intf = this.config.monitoringInterface) {
    return this.getInterface(intf) && this.getInterface(intf).ip_address;
  }

  isMyIP(ip, monitoringOnly = true) {
    if (!ip) return false
    let interfaces = this.getInterfaces(monitoringOnly);
    return interfaces.some(i => i.ip_address === ip);
  }

  myIp6(intf = this.config.monitoringInterface) {
    return this.getInterface(intf) && this.getInterface(intf).ip6_addresses;
  }

  isMyIP6(ip6, monitoringOnly = true) {
    let interfaces = this.getInterfaces(monitoringOnly);
    return interfaces.some(i => i.ip6_addresses && i.ip6_addresses.includes(ip6));
  }

  isMyMac(mac) {
    if (!mac) return false

    const interfaces = this.getLogicInterfaces();
    const macUpper = mac.toUpperCase()
    const nics = Object.keys(this.nicinfo);
    return interfaces.some(i => i.mac_address && i.mac_address.toUpperCase() === macUpper)
      || nics.some(nic => this.nicinfo[nic] && this.nicinfo[nic].mac_address && this.nicinfo[nic].mac_address.toUpperCase() === macUpper);
  }

  myMAC(intf = this.config.monitoringInterface) {
    return this.getInterface(intf)
      && this.getInterface(intf).mac_address
      && this.getInterface(intf).mac_address.toUpperCase();
  }

  myGateway(intf = this.config.monitoringInterface) {
    return this.getInterface(intf) && this.getInterface(intf).gateway;
  }

  myGateway6(intf = this.config.monitoringInterface) {
    return this.getInterface(intf) && this.getInterface(intf).gateway6;
  }

  mySubnet(intf = this.config.monitoringInterface) {
    return this.getInterface(intf) && this.getInterface(intf).subnet;
  }
};
