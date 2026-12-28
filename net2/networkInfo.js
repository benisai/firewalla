/*    Copyright 2019-2025 Firewalla Inc.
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

const { Address4, Address6 } = require('ip-address');
const _ = require('lodash');

// Shared by appliance and standalone startup. Keep the appliance's per-interface
// write order and DHCP gateway lookup without loading its services here.
module.exports = async function networkInfo({
  intfNameMap, routerConfig, defaultWanIntfName, mode, dhcpMode, layer2, onInterface
}) {
  const networkInfos = [];
  for (const intfName in intfNameMap) {
    const intf = intfNameMap[intfName]
    const ip4 = intf.state.ip4 ? new Address4(intf.state.ip4) : null;
    const searchDomains = (routerConfig && routerConfig.dhcp && routerConfig.dhcp[intfName] && routerConfig.dhcp[intfName].searchDomain) || [];
    const localDomains = intf.config && intf.config.extra && intf.config.extra.localDomains || [];
    let ip4s = [];
    let ip4Masks = [];
    let ip4Subnets = [];
    if (intf.state.ip4s && _.isArray(intf.state.ip4s)) {
      for (const i of intf.state.ip4s) {
        const ip4Addr = new Address4(i);
        if (!ip4Addr.isValid())
          continue;
        ip4s.push(ip4Addr.correctForm());
        ip4Masks.push(new Address4(`255.255.255.255/${ip4Addr.subnetMask}`).startAddress().correctForm());
        ip4Subnets.push(i);
      }
    }
    if (ip4s.length === 0 && ip4) {
      ip4s.push(ip4.addressMinusSuffix);
      ip4Masks.push(new Address4(`255.255.255.255/${ip4.subnetMask}`).startAddress().correctForm());
      ip4Subnets.push(intf.state.ip4);
    }
    let ip6s = [];
    let ip6Masks = [];
    let ip6Subnets = [];
    if (intf.state.ip6 && _.isArray(intf.state.ip6)) {
      for (let i of intf.state.ip6) {
        const ip6Addr = new Address6(i);
        if (!ip6Addr.isValid())
          continue;
        ip6s.push(ip6Addr.correctForm());
        ip6Masks.push(new Address6(`ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff/${ip6Addr.subnetMask}`).startAddress().correctForm());
        ip6Subnets.push(i);
      }
    }
    let rt4Subnets = [];
    let rt6Subnets = [];
    if (intf.state.routableSubnets && _.isArray(intf.state.routableSubnets)) {
      for (const cidr of intf.state.routableSubnets) {
        let addr = new Address4(cidr);
        if (addr.isValid()) {
          rt4Subnets.push(`${addr.startAddress().correctForm()}/${addr.subnetMask}`);
        } else {
          addr = new Address6(cidr);
          if (addr.isValid()) {
            rt6Subnets.push(`${addr.startAddress().correctForm()}/${addr.subnetMask}`);
          }
        }
      }
    }
    let gateway = null;
    let gateway6 = null;
    let gatewayMac
    let dns = null;
    let dns6 = null;
    let resolver = null;
    let resolverFromWan = false;
    const resolverConfig = (routerConfig && routerConfig.dns && routerConfig.dns[intfName]) || null;
    let type = intf.config.meta.type;
    if (resolverConfig) {
      if (resolverConfig.useNameserversFromWAN) {
        const defaultRoutingConfig = routerConfig && routerConfig.routing && ((routerConfig.routing[intfName] && routerConfig.routing[intfName].default) || (routerConfig.routing.global && routerConfig.routing.global.default));
        resolverFromWan = true;
        if (defaultRoutingConfig) {
          let viaIntf = defaultRoutingConfig.viaIntf;
          if (defaultRoutingConfig === routerConfig.routing.global.default) // use default dns from global default WAN interface if no interface-specific default WAN is configured
            viaIntf = defaultWanIntfName;
          if (intfNameMap[viaIntf]) {
            resolver = intfNameMap[viaIntf].config.nameservers || intfNameMap[viaIntf].state.dns;
            const resolv6 = intfNameMap[viaIntf].config.dns6Servers || intfNameMap[viaIntf].state.dns6;
            if (resolv6)
              resolver = resolver == null ? resolv6 : resolver.concat(resolv6);
          }
        }
      } else {
        if (resolverConfig.nameservers)
          resolver = resolverConfig.nameservers;
        if (resolverConfig.dns6Servers)
          resolver = resolver == null ? resolverConfig.dns6Servers : resolver.concat(resolverConfig.dns6Servers)
      }
    }
    dns = intf.config.nameservers || intf.state.dns;
    dns6 = intf.config.dns6Servers || intf.state.dns6;
    switch (intf.config.meta.type) {
      case "wan": {
        gateway = intf.config.gateway || intf.state.gateway;
        gateway6 = intf.config.gateway6 || intf.state.gateway6;
        // only bridge mode reads a WAN's gatewayMac, and bridge mode runs on the dhcp mode key
        if (!intfName.startsWith("pppoe") && mode === dhcpMode) {
          gatewayMac = gateway && await layer2.getMACAsync(gateway) || gateway6 && await layer2.getMAC6Async(gateway6, intfName);
        }
        break;
      }
      case "lan": {
        // no gateway and dns for lan interface, gateway and dns in dhcp does not mean the same thing
        gateway = null;
        gateway6 = null;
        break
      }
    }
    // always consider wan as lan in DHCP mode, which will affect port forward and VPN client
    if (mode === dhcpMode && type === "wan")
      type = "lan";

    const redisIntf = {
      name:         intfName,
      desc:         intf.config.meta.name,
      uuid:         intf.config.meta.uuid,
      mac_address:  intf.state.mac,
      ip_address:   ip4 ? ip4.addressMinusSuffix : null,
      subnet:       intf.state.ip4,
      netmask:      ip4 ? Address4.fromInteger(((0xffffffff << (32-ip4.subnetMask)) & 0xffffffff) >>> 0).address : null,
      gateway_ip:   gateway,
      gateway:      gateway,
      ip4_addresses: ip4s.length > 0 ? ip4s : null,
      ip4_subnets:  ip4Subnets.length > 0 ? ip4Subnets : null,
      ip4_masks:    ip4Masks.length > 0 ? ip4Masks : null,
      ip6_addresses: ip6s.length > 0 ? ip6s : null,
      ip6_subnets:  ip6Subnets.length > 0 ? ip6Subnets : null,
      ip6_masks:    ip6Masks.length > 0 ? ip6Masks : null,
      gateway6:     gateway6,
      dns:          dns,
      dns6:         dns6,
      resolver:     resolver,
      resolverFromWan: resolverFromWan,
      // carrier:      intf.state && intf.state.carrier == 1, // need to find a better place to put this
      conn_type:    'Wired', // probably no need to keep this,
      type:         type,
      rtid:         intf.state.rtid || 0,
      searchDomains: searchDomains,
      localDomains: localDomains,
      rt4_subnets: rt4Subnets.length > 0 ? rt4Subnets : null,
      rt6_subnets: rt6Subnets.length > 0 ? rt6Subnets : null
    }

    if (gatewayMac) redisIntf.gatewayMac = gatewayMac

    if (intf.state && intf.state.wanConnState) {
      redisIntf.ready = intf.state.wanConnState.ready || false;
      redisIntf.active = intf.state.wanConnState.active || false;
      redisIntf.pendingTest = intf.state.wanConnState.pendingTest || false;
      if (intf.state.wanConnState.backup === true)
        redisIntf.backup = true;
    }

    if (intf.state && intf.state.hasOwnProperty("essid")) {
      redisIntf.essid = intf.state.essid;
    }

    if (intf.state && intf.state.hasOwnProperty("vendor")) {
      redisIntf.vendor = intf.state.vendor;
    }

    if (intf.state && intf.state.hasOwnProperty("origDns")) {
      redisIntf.origDns = intf.state.origDns;
    }

    if (intf.state && intf.state.hasOwnProperty("origDns6")) {
      redisIntf.origDns6 = intf.state.origDns6;
    }

    if (intf.state && intf.state.hasOwnProperty("pds")) {
      redisIntf.pds = intf.state.pds;
    }

    if (intf.config.vid) {
      redisIntf.vid = intf.config.vid
    } else if (intfName.startsWith("br") && Array.isArray(intf.config.intf) && !_.isEmpty(intf.config.intf)) {
      const vid = intfNameMap[intf.config.intf[0]].config.vid
      if (vid) redisIntf.vid = vid
    }

    if (onInterface) await onInterface(intfName, redisIntf);
    networkInfos.push(redisIntf);
  }
  return networkInfos;
};
