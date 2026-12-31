'use strict';

const {config} = require('../../standalone/runtime');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const {createHash} = require('node:crypto');
const {once} = require('node:events');

// Observe the host's existing configuration. Never infer WAN/LAN roles from NIC order.
function activeRoles() {
  try {
    const platform = require('../platform/PlatformLoader').getPlatform();
    const file=platform.getNetworkStatePath();
    const roles=JSON.parse(fs.readFileSync(file,'utf8'));
    const health=require('node:path').join(require('node:path').dirname(file),'wan-health.json');
    if (fs.existsSync(health)) roles.standby=JSON.parse(fs.readFileSync(health,'utf8'));
    if (roles.standby?.primaryGateway) roles.gateway=roles.standby.primaryGateway;
    roles.tagged=fs.readdirSync(require('node:path').dirname(file))
      .flatMap(f=>/^vlan-([1-9]\d{0,3})\.ready$/.test(f)?['fwv'+f.slice(5,-6)]:[]);
    return roles;
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}

function interfaces(source = os.networkInterfaces(), roles = {}) {
  const result = Object.create(null);
  for (const [name, entries] of Object.entries(source)) {
    const external = entries.filter(e => !e.internal && e.cidr);
    if (!external.length) continue;
    const addresses = family => external.filter(e => e.family === family).map(e => e.cidr);
    const ip4s = addresses('IPv4');
    const id = createHash('sha256').update('firewalla-interface/' + name).digest('hex').slice(0, 32);
    const uuid = id.replace(/^(........)(....).(...).(...)(.+)$/, '$1-$2-8$3-8$4-$5');
    const type = name === roles.wan || name === roles.standby?.name ? 'wan' : (name === roles.lan || roles.tagged?.includes(name)) ? 'lan' : 'unassigned';
    result[name] = {
      config: {meta: {name, intfName: name, uuid, type}},
      state: {gateway: name===roles.wan ? roles.gateway : name===roles.standby?.name ? roles.standby.gateway : undefined, mac: external[0].mac, ip4: ip4s[0] || null, ip4s, ip6: addresses('IPv6')}
    };
  }
  return result;
}

// Only the read side of the plugin registry is available to the loopback API.
class ObservedLink extends require('../plugins/interface/link')(class {}) {
  constructor(name, entry, read) {
    super();
    this.name = name;
    this.networkConfig = entry.config;
    this.observed = entry.state;
    this.read = read;
  }

  async _getSysFSClassNetValue(key) {
    if (!/^[a-zA-Z0-9_.:@-]{1,15}$/.test(this.name) || this.name === '..' || this.name === '.') return null;
    try { return (await this.read('/sys/class/net/'+this.name+'/'+key,'utf8')).trim(); }
    catch { return null; } // Virtual NICs and disconnected ports may lack link data.
  }

  async state() {
    const [carrier,operstate,speed] = await Promise.all([this.carrierState(),this.operstateState(),this.linkSpeed()]);
    return {...this.observed,carrier,operstate,speed:speed>0 ? speed : null};
  }
}

function queries(entries, read=fs.promises.readFile) {
  const links = Object.create(null);
  for (const [name,entry] of Object.entries(entries)) links[name] = new ObservedLink(name,entry,read);
  const registry = require('../plugins/registry')(()=>({interface:links}));
  const InterfaceQueries = require('./interface_queries')(registry);
  // NetworkSetup populates objects as asynchronous state reads finish. Preserve
  // the host's interface order even when a driver responds later than its peers.
  class OrderedQueries extends InterfaceQueries {
    async getInterfaces() {
      const states = await super.getInterfaces();
      return Object.fromEntries(Object.keys(links).map(name=>[name,states[name]]));
    }
  }
  const view = new OrderedQueries();
  view.wanLinks = async () => {
    const plugins = require('../sensors/wan_probe').wanPlugins(registry);
    return Object.fromEntries(await Promise.all(plugins.map(async plugin=>
      [plugin.name,{carrierReady:await plugin.readyToConnect(),gateway:plugin.observed.gateway}])));
  };
  return view;
}

const routes = new Map([
  ['/v1/config/interfaces','getInterfaces'],
  ['/v1/config/wans','getWANs'],
  ['/v1/config/lans','getLANs'],
  ['/v1/config/wan/links','wanLinks']
]);

async function start(port = config.routerPort) {
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' || !routes.has(req.url)) {
      res.writeHead(404).end('{}');
      return;
    }
    try {
      const view = queries(interfaces(os.networkInterfaces(),activeRoles()));
      res.end(JSON.stringify(await view[routes.get(req.url)]()));
    } catch (err) {
      console.error(err.message);
      res.writeHead(503).end('{}');
    }
  });
  server.listen(port, config.host);
  await once(server, 'listening');
  console.log('FireRouter observing interfaces on 127.0.0.1:' + server.address().port);
  return server;
}

module.exports = {start, interfaces, queries};
