'use strict';

const {health} = require('./zeek/capture');
const {collect} = require('./sensors');
const {config,redis} = require('./runtime');
const networkInfo = require('../net2/networkInfo');

// Keep observations separate from the appliance's active routing and policy keys.
const key = config.snapshot;
async function observe(port) {
  const response = await fetch('http://' + config.host + ':' + port + '/v1/config/interfaces', {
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
  const system = require('../net2/SysManager');
  const platform = require('../platform/PlatformLoader').getPlatform();
  const {call} = redis();
  const hosts = require('./hosts').hostStore(call);
  let previous = [];
  let ready = false;
  async function refresh() {
    try {
      const interfaces = system.refresh(await observe(config.routerPort));
      const monitored = system.getMonitoringInterfaces();
      const lan = monitored.find(i=>i.type==='lan' && i.subnet);
      if (lan && !ready) {
        const prior = JSON.parse(await call('get',key) || 'null');
        if (Array.isArray(prior?.devices)) previous = prior.devices;
      }
      const sensors = await collect(interfaces, previous, monitored);
      try {
        if (lan) sensors.offlineDevices = await hosts.sync(lan,sensors.devices);
        sensors.hostRecords = true;
      } catch (err) {
        // Keep live observations and policy controls available during a storage fault.
        sensors.hostRecords = false;
        sensors.errors.push('Device history unavailable. Check FireMain logs.');
        console.error('Host records:',err.message);
      }
      previous = sensors.devices;
      await call('setex',key,config.snapshotTTL,JSON.stringify({platform:platform.getName(),observedAt: Date.now(), interfaces, zeek:health(), ...sensors}));
      if (!ready) console.log('FireMain observing %d interface(s), %s', interfaces.length,
        sensors.policies ? sensors.policies.rules + ' local rules installed' : 'no confirmed local policy state');
      ready = true;
    } catch (err) {
      ready = false;
      console.error('FireMain waiting for local services:', err.message, err.cause?.message || '');
    }
    setTimeout(refresh, ready ? config.refreshMs : 3000);
  }
  await refresh();
}

module.exports = {start, observe};
