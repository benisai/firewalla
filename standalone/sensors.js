'use strict';

const {readFile} = require('node:fs/promises');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const {isIPv4,isIPv6} = require('node:net');
const {Address4} = require('ip-address');
const isMacAddress = require('../net2/isMacAddress');
const {arpTable} = require('../net2/hostIdentity');
const {status} = require('./hosts');
const Neighbor = require('../sensor/neighbor6')(class {});
const leaseHost = require('../sensor/leaseHost');
const exec = promisify(execFile);

// A lease is an assignment, not proof that a device is still online.
function discover(lan, leases, neighbors, previous, now) {
  const subnet = new Address4(lan.subnet);
  const excluded = new Set([lan.ip_address, subnet.startAddress().correctForm(), subnet.endAddress().correctForm()]);
  const byIP = new Map();
  function valid(mac, address) {
    return typeof mac === 'string' && isMacAddress(mac) && mac !== '00:00:00:00:00:00' &&
      !(parseInt(mac.slice(0, 2), 16) & 1) && mac !== lan.mac_address?.toUpperCase() &&
      isIPv4(address) && !excluded.has(address) && new Address4(address).isInSubnet(subnet);
  }
  for (const line of leases.split('\n')) {
    const [expiry, hw, ip, hostname] = line.trim().split(/\s+/);
    const mac = hw?.toUpperCase();
    if (!valid(mac, ip) || !/^\d+$/.test(expiry) || (+expiry && +expiry <= now)) continue;
    const host = leaseHost({mac, ip, hostname:hostname === '*' ? undefined : hostname});
    byIP.set(ip, {...host, leaseExpires: Number(expiry)});
  }
  for (const row of neighbors) {
    const mac = row.lladdr?.toUpperCase();
    if ((row.dev && row.dev !== lan.name) || !valid(mac, row.dst)) continue;
    const state = row.state?.[0];
    if (!['REACHABLE','STALE','DELAY','PROBE','PERMANENT'].includes(state)) continue;
    const lease = byIP.get(row.dst);
    if (lease && lease.mac !== mac && state !== 'REACHABLE') continue;
    const host = lease?.mac === mac ? lease :
      {mac, ipv4:row.dst, ipv4Addr:row.dst, from:'neighbor'};
    host.neighborState = state;
    if (state === 'REACHABLE') host.lastActiveTimestamp = now;
    byIP.set(row.dst, host);
  }
  const hosts = new Map();
  for (const host of byIP.values()) {
    const old = hosts.get(host.mac);
    if (!old || host.lastActiveTimestamp || (!old.lastActiveTimestamp && host.leaseExpires !== undefined))
      hosts.set(host.mac, host);
  }
  for (const old of previous) {
    const host = hosts.get(old.mac);
    if (host) {
      host.firstFoundTimestamp = old.firstFoundTimestamp;
      host.lastActiveTimestamp ??= old.lastActiveTimestamp;
    }
  }
  for (const host of hosts.values()) {
    host.firstFoundTimestamp ??= now;
    host.intf = lan.uuid;
    host.status = status(host,now);
  }
  return [...hosts.values()];
}

// Correlate passive IPv6 evidence with a validated LAN MAC. Never grant access
// or create a device from an IPv6 neighbor alone.
function attachIPv6(lan, devices, text) {
  const byMac = new Map(devices.map(d=>[d.mac,d]));
  for (const d of devices) d.ipv6Addr = [];
  const seen = new Set();
  for (const line of text.split('\n')) {
    const entry = Neighbor.parseNeighbor(line);
    if (!entry || entry.intf !== lan.name || !isIPv6(entry.ip6) || entry.ip6.includes('%') ||
        /^(ff|::)/i.test(entry.ip6) || lan.ip6_addresses?.includes(entry.ip6) ||
        !Neighbor.isRecent(entry,null,300) || seen.has(entry.ip6)) continue;
    const d = byMac.get(entry.mac);
    if (d && d.ipv6Addr.length<8) {
      d.ipv6Addr.push(entry.ip6);
      seen.add(entry.ip6);
    }
  }
  for (const d of devices) d.ipv6Addr.sort();
}

async function collect(interfaces, previous = [], monitored = interfaces) {
  const lan = monitored.find(i => i.type === 'lan' && i.subnet);
  if (process.platform !== 'linux') return {devices:[], links:[], policies:null, errors:[]};
  const errors = [];
  async function sensor(name, fn, fallback) {
    try { return await fn(); }
    catch (err) { errors.push(name + ': ' + err.message); return fallback; }
  }
  const ip = async args => JSON.parse((await exec('ip', ['-j', ...args], {timeout:3000})).stdout);
  async function neighbors4() {
    try { return await ip(['-4','neigh','show','dev',lan.name]); }
    catch {
      const table = arpTable(await readFile('/proc/net/arp','utf8'),lan.name);
      return Object.values(table).map(h=>({dst:h.ipv4Addr,lladdr:h.mac,state:['STALE']}));
    }
  }
  const [leases, neighbors, links, policies, ipv6] = await Promise.all([
    lan ? sensor('leases', () => readFile('/run/firewalla-network/leases','utf8'), '') : '',
    lan ? sensor('neighbors', neighbors4, []) : [],
    sensor('links', () => ip(['-s','link','show']), []),
    lan ? sensor('policies', async () => JSON.parse(await readFile('/run/firewalla-network/policies.json','utf8')), null) : null,
    lan ? sensor('IPv6 neighbors', async ()=>(await exec('ip',['-6','-s','neigh','show'],{timeout:3000})).stdout, null) : null
  ]);
  const devices = lan ? discover(lan, leases, neighbors, previous.filter(d => d.intf === lan.uuid), Math.floor(Date.now()/1000)) : [];
  if (lan && ipv6 !== null) attachIPv6(lan,devices,ipv6);
  return {devices, links:linkCounters(interfaces,links), policies, errors};
}

function linkCounters(interfaces,links) {
  const names = new Set(interfaces.map(i=>i.name));
  return links.filter(l=>names.has(l.ifname)).map(l=>{
    const counters = l.stats64 || l.stats;
    return {name:l.ifname,state:l.operstate,index:l.ifindex,rxBytes:counters?.rx?.bytes,txBytes:counters?.tx?.bytes};
  });
}

module.exports = {attachIPv6,discover,collect,linkCounters};
