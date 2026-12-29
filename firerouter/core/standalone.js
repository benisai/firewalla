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
    return JSON.parse(fs.readFileSync(platform.getNetworkStatePath(), 'utf8'));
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
    const type = name === roles.wan ? 'wan' : name === roles.lan ? 'lan' : 'unassigned';
    result[name] = {
      config: {meta: {name, intfName: name, uuid, type}},
      state: {gateway: type === 'wan' ? roles.gateway : undefined, mac: external[0].mac, ip4: ip4s[0] || null, ip4s, ip6: addresses('IPv6')}
    };
  }
  return result;
}

async function start(port = config.routerPort) {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' || req.url !== '/v1/config/interfaces') {
      res.writeHead(404).end('{}');
      return;
    }
    try {
      res.end(JSON.stringify(interfaces(os.networkInterfaces(), activeRoles())));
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

module.exports = {start, interfaces};
