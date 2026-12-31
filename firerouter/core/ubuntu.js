'use strict';

const fs = require('node:fs');
const {isIPv4} = require('node:net');
const {Address4} = require('ip-address');
const validateConfig = require('./validate_config');
const {wanNamesOfRoutingConfig} = require('../util/wan_names');
const dnsPlugin = require('../plugins/dns/render');
const pluginConfig = {plugins:['routing','dhcp','dns','nat'].map(config_path=>({config_path}))};
const dhcp = require('../plugins/dhcp/render');
const masquerade = require('../plugins/nat/masquerade');

function check(ok, message) {
  if (!ok) throw Error(message);
}

function subnet(cidr) {
  const [ip, prefix, ...extra] = String(cidr).split('/');
  check(!extra.length && isIPv4(ip) && /^(?:[1-9]|[12]\d|30)$/.test(prefix), 'Invalid IPv4 CIDR');
  const addr = new Address4(cidr);
  const start = addr.startAddress().correctForm();
  const end = addr.endAddress().correctForm();
  const mask = new Address4('255.255.255.255/' + prefix).startAddress().correctForm();
  const usable = v => isIPv4(v) && new Address4(v).isInSubnet(addr) && v !== start && v !== end;
  check(usable(ip), 'Interface address is network or broadcast');
  return {ip, start, end, mask, usable, network: start + '/' + prefix};
}

function render(config) {
  // Upstream validation fills in missing UUIDs. Keep the signed-off input unchanged.
  const errors = validateConfig(structuredClone(config),{incoming:true},pluginConfig);
  check(!errors.length, errors[0]);
  check(Object.keys(config.interface).every(k=>k==='phy'), 'Only physical interfaces supported');
  const phy = config.interface.phy || {};
  const names = Object.keys(phy);
  check(names.length === 2 && names.every(n => /^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(n) &&
    n !== 'lo' && phy[n]?.enabled === true), 'Expected two enabled Ethernet interfaces');
  const role = type => names.find(n => phy[n].meta?.type === type);
  const wan = role('wan'), lan = role('lan');
  check(wan && lan && config.routing?.global?.default?.viaIntf === wan, 'Invalid WAN/LAN routing');
  const via = wanNamesOfRoutingConfig(config.routing.global).filter(i=>i!=null);
  check(via.length === 1 && via[0] === wan && Object.keys(config.routing).length === 1,
    'Expected one default WAN');
  check([config.dhcp,config.dns].every(section=>section && Object.keys(section).length === 1 && section[lan]) &&
    !config.dhcp[lan].relay && !config.dhcp[lan].extraOptions && names.every(n=>!phy[n].ipv4s),
    'Expected one local DHCP and DNS service without aliases, relay or extra options');
  const rules = Object.values(config.nat || {});
  check(rules.length === 1 && rules[0].in === lan && rules[0].out === wan, 'Expected LAN to WAN NAT');
  const local = subnet(phy[lan].ipv4);
  check(!phy[lan].dhcp && +phy[lan].ipv4.split('/')[1] >= 8 &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(local.start) &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(local.end), 'Expected private static LAN');
  const pool = config.dhcp?.[lan];
  const {from, to} = pool?.range || {};
  const number = ip => parseInt(new Address4(ip).bigInteger().toString(), 10);
  check(pool?.gateway === local.ip && pool.subnetMask === local.mask && local.usable(from) &&
    local.usable(to) && number(from) <= number(to) &&
    (number(local.ip) < number(from) || number(local.ip) > number(to)), 'Invalid DHCP range or gateway');
  check(Number.isSafeInteger(pool.lease) && pool.lease >= 120 && pool.lease <= 31536000 &&
    pool.nameservers?.length === 1 && pool.nameservers[0] === local.ip, 'Invalid lease or LAN DNS');
  const dns = config.dns?.[lan];
  const servers = dns?.nameservers;
  const auto = dns?.useNameserversFromWAN === true;
  check(auto ? !servers : Array.isArray(servers) && servers.length && servers.every(ip =>
    isIPv4(ip) && !local.usable(ip) && !ip.startsWith('127.') && ip !== '0.0.0.0'), 'Invalid DNS upstream');
  const resolvers = auto ? ['127.0.0.53'] : dnsPlugin.ipv4Servers(servers);
  check(auto || resolvers.length === servers.length, 'Invalid resolver');
  const upstream = phy[wan];
  const ethernet = {dhcp4: upstream.dhcp === true};
  if (ethernet.dhcp4) {
    check(!upstream.ipv4 && !upstream.gateway, 'Ambiguous WAN settings');
  } else {
    const remote = subnet(upstream.ipv4);
    check(remote.usable(upstream.gateway) && upstream.gateway !== remote.ip && !auto &&
      (number(remote.end) < number(local.start) || number(remote.start) > number(local.end)),
      'Static WAN requires a distinct subnet, gateway and explicit DNS');
    ethernet.addresses = [upstream.ipv4];
    ethernet.routes = [{to:'0.0.0.0/0', via:upstream.gateway}];
    ethernet.nameservers = {addresses:servers};
  }
  const netplan = {network:{version:2, ethernets:{
    [wan]: {...ethernet, renderer:'networkd'},
    [lan]: {renderer:'networkd', dhcp4:false, dhcp6:false, 'accept-ra':false, addresses:[phy[lan].ipv4]}
  }}};
  // Retain the upstream listener and cache defaults without appliance paths or accounts.
  const template = fs.readFileSync(__dirname + '/../etc/dnsmasq.dns.conf.template', 'utf8');
  const base = template.split('\n').filter(line =>
    /^(port=|interface=|bind-interfaces$|except-interface=|bogus-priv$|cache-size=|strict-order$|localise-queries$)/.test(line));
  const dnsmasq = [
    dnsPlugin.render(base.join('\n'), lan, phy[lan].meta.uuid),
    'no-resolv', 'no-hosts', 'domain-needed', 'dhcp-authoritative',
    'dhcp-leasefile=/run/firewalla-network/leases', 'pid-file=/run/firewalla-network/dnsmasq.pid',
    ...resolvers.map(ip => 'server=' + ip),
    dhcp(lan, [], from, to, local.mask, pool.lease, local.ip, pool.nameservers), ''
  ].join('\n');
  return {wan, lan, network:local.network, gateway:local.ip, auto, netplan, dnsmasq,
    nat:masquerade(local.network, wan, 'firewalla-router')};
}

module.exports = {render,subnet};
if (require.main === module) {
  console.log(JSON.stringify(render(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))), null, 2));
}
