'use strict';

// No appliance config loader, subscriptions or remote defaults. All service
// endpoints are loopback-only. Tests may request ephemeral HTTP listeners.
const {promisify} = require('node:util');
function port(name, fallback) {
  const value = Number(process.env['FIREWALLA_'+name+'_PORT'] ?? fallback);
  if (!Number.isInteger(value) || value < (name === 'REDIS' ? 1 : 0) || value > 65535)
    throw Error('Invalid local '+name+' port');
  return value;
}

const config = Object.freeze({
  host:'127.0.0.1', routerPort:port('ROUTER',8837), apiPort:port('API',8838),
  redisPort:port('REDIS',6379), snapshot:'firewalla:standalone:network',
  snapshotTTL:45, refreshMs:15000
});

function redis(onError=err=>console.error('Local Redis:',err.message)) {
  const client = require('redis').createClient({
    host:config.host, port:config.redisPort, enable_offline_queue:false, retry_strategy:()=>2000
  });
  client.on('error',onError);
  return {client, call:(cmd,...args)=>promisify(client[cmd].bind(client))(...args)};
}

module.exports = {config,redis};
