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

// Synchronous validation shared by appliance plugins and the Ubuntu plan renderer.
const _ = require('lodash');
const {Address4} = require('ip-address');
const uuid = require('uuid');
const net = require('net');
const util = require('../util/validation');
const routing = require('../util/wan_names');

const { INTF_NAME_REGEX, isValidIntfName } = util;
// keys of the non-interface plugin sections are free form labels rather than kernel interface
// names, so keep the same charset but do not impose IFNAMSIZ on them
const PLUGIN_NAME_REGEX = /^[A-Za-z0-9._:@-]{1,64}$/;

// net.isIPv4 and not Address4 here: the value lands in a dnsmasq conf line, and Address4 also
// accepts a prefix length and leading zeros
const isIPv4 = (value) => _.isString(value) && net.isIPv4(value);

// error message for a dhcp entry that relays to remote servers, or null when it can be applied.
// ipv4s are the static addresses config.interface gives the interface of the same name.
// The entry may also carry the fields of a local server (an older app writes a default one next
// to relay); dhcp_plugin ignores them in relay mode, so none of them is checked here
function validateDhcpRelay(name, entry, ipv4s) {
  const relay = entry.relay;
  if (!_.isPlainObject(relay))
    return `relay of dhcp ${name} is not an object`;
  if (!_.isArray(relay.servers) || _.isEmpty(relay.servers))
    return `relay servers of dhcp ${name} is not a non-empty list`;
  for (const server of relay.servers) {
    if (!isIPv4(server))
      return `relay server of dhcp ${name} is not an ipv4 address ${server}`;
  }
  // dnsmasq picks a relay by the addresses of the device a request arrives on, so an alias is
  // not a network of its own
  if (name.includes(":"))
    return `relay of dhcp ${name} is not supported on a virtual interface`;
  if (ipv4s.length !== 1)
    return `relay of dhcp ${name} needs interface ${name} to have exactly one static ipv4`;
  const local = ipv4s[0].split("/")[0];
  if (!isIPv4(local))
    return `ipv4 of ${name} is not valid for dhcp relay ${ipv4s[0]}`;
  // dnsmasq drops a relay to its own address silently, so DHCP would just stop working
  if (relay.servers.includes(local))
    return `relay server of dhcp ${name} is the address of ${name} itself`;
  return null;
}

// incoming: the config arrives through config/set. A check that only makes sense for new input
// runs then, since a saved config has to keep applying at boot and on revert
function validateConfig(config, { incoming = false } = {}, pluginConfig) {
  if (!config)
    return ["config is not defined"];
  if (!config.interface)
    return ["interface is not defined"];
  // Values from here reach line-oriented config files that root daemons read and command lines
  // all over the plugins, so a control character in any of them can start a directive or a
  // command of its own. Reject the whole config here rather than per sink: this runs before
  // tryApplyConfig, so nothing that fails it ever reaches the network, and it covers the
  // sections no plugin in this repo parses (apc, the wireguard `extra` tree) as well as the ones
  // that do. The per sink guards stay as defence in depth. util.findControlChar exempts the ssid
  // alone, and documents why. This matches what firewalla rejects on its side.
  const ctrlCharPath = util.findControlChar(config);
  if (ctrlCharPath)
    return [`control character in ${ctrlCharPath}`];
  // plugin_loader creates an instance per key of every registered config_path, and those keys
  // are interpolated into shell commands and file paths in most plugins. config.interface is
  // checked separately below against the stricter kernel interface name rules.
  for (const pluginConf of pluginConfig.plugins || []) {
    const configPath = pluginConf.config_path;
    if (!configPath || configPath.startsWith("interface."))
      continue;
    const section = _.get(config, configPath.split("."));
    if (!_.isObject(section))
      continue;
    for (const name of Object.keys(section)) {
      if (!PLUGIN_NAME_REGEX.test(name))
        return [`${configPath} name is not valid ${name}`];
      // nat names its egress interface in a value and interpolates it into an iptables rule
      // without ever resolving it through the plugin registry
      if (configPath === "nat") {
        const oif = section[name] && section[name].out;
        // a null out was accepted before and nat_plugin skips a falsy oif, so only check set values
        if (oif != null && !isValidIntfName(oif))
          return [`out of nat ${name} is not valid ${oif}`];
      }
      // routing names its WANs in values, and they reach ip rule as <wan>_default table names
      if (configPath === "routing") {
        for (const viaIntf of routing.wanNamesOfRoutingConfig(section[name])) {
          if (viaIntf && !isValidIntfName(viaIntf))
            return [`viaIntf of routing ${name} is not valid ${viaIntf}`];
        }
      }
      // a dhcp extraOptions key is a DHCP option code, and dhcp_plugin emits every entry as
      // `dhcp-option=tag:<iface>,<key>,<value>`. dnsmasq reads an unrecognised leading word as a
      // tag, so a non-numeric key produces a line it still accepts - and one named `notes` or
      // `ssid` would reach it carrying the control character exemption those names hold in
      // util.findControlChar, turning a line break in the value into a directive of its own.
      // The app already restricts the code to 0-255 in its own editor, so this rejects nothing
      // it can produce. A relay entry is skipped: dhcp_plugin never reads its extraOptions.
      if (configPath === "dhcp") {
        const extraOptions = section[name] && section[name].extraOptions;
        if (_.isNil(_.get(section[name], "relay")) && _.isObject(extraOptions)) {
          for (const code of Object.keys(extraOptions)) {
            // digits only as well as in range: the key is interpolated into the conf line, and
            // toBoundedInt on its own would accept the surrounding whitespace it trims
            if (!/^\d+$/.test(code) || util.toBoundedInt(code, 0, 255) === null)
              return [`extraOptions of dhcp ${name} is not a dhcp option code ${code}`];
          }
        }
        // a network served locally needs a range, or dhcp_plugin writes a broken dhcp-range line
        const entry = section[name];
        if (incoming && _.isNil(_.get(entry, "relay")) && !(isIPv4(_.get(entry, ["range", "from"])) && isIPv4(_.get(entry, ["range", "to"]))))
          return [`range of dhcp ${name} is not a valid ipv4 range`];
      }
    }
  }
  const ifaceIp4PrefixMap = {};
  const ipv4sByIntf = new Map();
  const wanIntfs = [];
  for (const ifaceType in config.interface) {
    const ifaces = config.interface[ifaceType];
    for (const name in ifaces) {
      // interface names are interpolated into shell commands all over the plugins, reject
      // anything that could not be a real kernel interface name in the first place
      if (!INTF_NAME_REGEX.test(name))
        return [`interface name is not valid ${name}`];
      const iface = ifaces[name];
      // vlan/bond/pppoe name their lower interface here and it is interpolated into ip commands
      // before the plugin looks it up, so hold references to the same rules as the keys
      const lowerIntfs = _.isArray(iface.intf) ? iface.intf : (_.isString(iface.intf) ? [iface.intf] : []);
      for (const lowerIntf of lowerIntfs) {
        if (!isValidIntfName(lowerIntf))
          return [`intf of ${name} is not valid ${lowerIntf}`];
      }
      // wireguard/amneziawg bind to a WAN through a <bindIntf>_default ip rule; a falsy value means unbound
      if (iface.bindIntf && !isValidIntfName(iface.bindIntf))
        return [`bindIntf of ${name} is not valid ${iface.bindIntf}`];
      // a fixed dhcpv6 duid is written to the duid file through a shell command, and on pppoe it
      // is only applied once ipv6 comes up, too late to reject the config
      if (iface.dhcp6 && iface.dhcp6.duid !== undefined && !util.normalizeDuid(iface.dhcp6.duid))
        return [`dhcp6.duid of ${name} is not valid`];
      const meta = iface.meta || {};
      if (!meta.uuid)
        meta.uuid = uuid.v4();
      // reject a malformed caller supplied uuid rather than regenerating it silently
      else if (!util.isValidUUID(meta.uuid))
        return [`meta.uuid of ${name} is not valid ${meta.uuid}`];
      iface.meta = meta;
      const wanType = meta.type;
      if (wanType === "wan")
        wanIntfs.push(name);
      if (iface.ipv4 && _.isString(iface.ipv4) || iface.ipv4s && _.isArray(iface.ipv4s)) {
        let ipv4s = [];
        if (iface.ipv4 && _.isString(iface.ipv4))
          ipv4s.push(iface.ipv4);
        if (iface.ipv4s && _.isArray(iface.ipv4s))
          Array.prototype.push.apply(ipv4s, iface.ipv4s);
        ipv4s = ipv4s.filter((v, i, a) => a.indexOf(v) === i);
        ipv4sByIntf.set(name, ipv4s);
        for (const ipv4 of ipv4s) {
          const addr = new Address4(ipv4);
          if (!addr.isValid())
            return [`ipv4 of ${name} is not valid ${ipv4}`];
          // check ipv4 subnet conflict
          for (const prefix in ifaceIp4PrefixMap) {
            const i = ifaceIp4PrefixMap[prefix];
            const addr2 = new Address4(prefix);
            if ((addr.isInSubnet(addr2) || addr2.isInSubnet(addr)) && name !== i && !(wanType === "wan" && wanIntfs.includes(i)))
              return [`ipv4 of ${name} conflicts with ipv4 of ${i}`];
          }
          ifaceIp4PrefixMap[ipv4] = name;
        }
      }
    }
  }
  const dhcp = _.isObject(config.dhcp) ? config.dhcp : {};
  for (const name of Object.keys(dhcp)) {
    if (_.isNil(_.get(dhcp[name], "relay")))
      continue;
    const error = validateDhcpRelay(name, dhcp[name], ipv4sByIntf.get(name) || []);
    if (error)
      return [error];
  }
  return [];
}

module.exports = validateConfig;
