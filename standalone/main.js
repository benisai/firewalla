'use strict';

const {health} = require('./zeek/capture');
const {collect} = require('./sensors');
const redis = require('redis');
const networkInfo = require('../net2/networkInfo');
const {promisify} = require('node:util');

// Keep observations separate from the appliance's active routing and policy keys.
const key = 'firewalla:standalone:network';
async function observe(port) {
  const response = await fetch('http://127.0.0.1:' + port + '/v1/config/interfaces', {
    redirect: 'error', signal: AbortSignal.timeout(4000)
  });
  if (!response.ok) throw Error('FireRouter HTTP ' + response.status);
  const intfNameMap = await response.json();
  if (!intfNameMap || typeof intfNameMap !== 'object' || Array.isArray(intfNameMap) ||
      !Object.keys(intfNameMap).length) throw Error('No addressed interfaces from FireRouter');
  for (const [name, intf] of Object.entries(intfNameMap)) {
    if (intf?.config?.meta?.intfName !== name || !intf.config.meta.uuid || !intf.state)
      throw Error('Invalid FireRouter interface');
  }
  return networkInfo({intfNameMap, mode: 'observe', dhcpMode: 'dhcp'});
}

async function start() {
  const port = Number(process.env.FIREWALLA_ROUTER_PORT || 8837);
  const client = redis.createClient({
    host: '127.0.0.1', port: Number(process.env.FIREWALLA_REDIS_PORT || 6379),
    enable_offline_queue: false, retry_strategy: () => 2000
  });
  client.on('error', err => console.error('Local Redis:', err.message));
  const setex = promisify(client.setex.bind(client));
  let previous = [];
  let ready = false;
  async function refresh() {
    try {
      const interfaces = await observe(port);
      const sensors = await collect(interfaces, previous);
      previous = sensors.devices;
      await setex(key, 45, JSON.stringify({observedAt: Date.now(), interfaces, zeek:health(), ...sensors}));
      if (!ready) console.log('FireMain observing %d interface(s), %s', interfaces.length,
        sensors.policies ? sensors.policies.rules + ' local rules installed' : 'no confirmed local policy state');
      ready = true;
    } catch (err) {
      ready = false;
      console.error('FireMain waiting for local services:', err.message, err.cause?.message || '');
    }
    setTimeout(refresh, ready ? 15000 : 3000);
  }
  await refresh();
}

module.exports = {start, observe};
