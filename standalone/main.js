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
  let previous = [];
  let ready = false;
  async function refresh() {
    try {
      const interfaces = system.refresh(await observe(config.routerPort));
      const sensors = await collect(interfaces, previous, system.getMonitoringInterfaces());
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
