'use strict';

const {isIP} = require('node:net');
const isMac = require('../net2/isMacAddress');
const {REDIS_KEY_HOST_ACTIVE:active} = require('../net2/Constants');
const {activeHosts,allIPs,idleTime} = require('../net2/hostIdentity');
const names = 'firewalla:standalone:names';
const owner = 'firewalla:standalone:host-index';
const timing = { 'host.redis.mackey.expire':31536000, 'host.redis.ip4key.expire':2592000,
  'host.redis.ip6key.expire':345600 };

function status(host, now) {
  return !host.lastActiveTimestamp ? 'unknown' : idleTime(host,now)>1800 ? 'idle' : 'recent';
}

// The legacy hash remains readable during upgrades and rollback. Never create a
// partial host record (without an expiry) when renaming a device.
function rename(call,mac,name) {
  return call('eval',`
    local cmd = ARGV[2] == '' and 'hdel' or 'hset'
    local function change(key, field)
      if cmd == 'hdel' then redis.call(cmd,key,field) else redis.call(cmd,key,field,ARGV[2]) end
    end
    change(KEYS[1],ARGV[1])
    if redis.call('hget',KEYS[2],'fwLocal') == '1' then change(KEYS[2],'name') end
    return 1`,2,names,'host:mac:'+mac,mac,name);
}

function hostStore(call) {
  const client = {};
  for (const cmd of ['eval','expireat','hget','hgetall','hmset','unlink','zadd','zrevrangebyscore'])
    client[cmd+'Async'] = (...args)=>call(cmd,...args);
  const Records = require('../net2/HostRecords')(client,{getConfig:()=>({timing})},console);
  class LocalRecords extends Records {
    invalidateMacEntryCache() {} // Each pass reads Redis directly.
  }
  const records = new LocalRecords();

  async function claim() {
    // Never adopt an existing appliance index on a shared Redis instance.
    const ok = await call('eval',`
      if redis.call('get',KEYS[1]) == 'v1' then return 1 end
      if redis.call('exists',KEYS[1],KEYS[2]) ~= 0 then return 0 end
      redis.call('set',KEYS[1],'v1')
      return 1`,2,owner,active);
    if (ok !== 1) throw Error('Existing host index. Use dedicated local Redis.');
  }

  async function save(device, now) {
    const mac = device.mac;
    const key = records.getMacKey(mac);
    const old = await call('hgetall',key) || {};
    if (Object.keys(old).length && old.fwLocal !== '1') throw Error('Existing host record');
    if (old.firstFoundTimestamp) device.firstFoundTimestamp = +old.firstFoundTimestamp;
    if (+old.lastActiveTimestamp > (device.lastActiveTimestamp || 0)) device.lastActiveTimestamp = +old.lastActiveTimestamp;
    if (!device.bname && old.bname) device.bname = old.bname;
    device.status = status(device,now);
    const prev6 = JSON.parse(old.ipv6Addr || '[]');
    const ipv6Addr = device.ipv6Addr ?? prev6;
    const {ipv4,ipv4Addr,intf,bname,firstFoundTimestamp,lastActiveTimestamp,from} = device;
    const host = {mac,ipv4,ipv4Addr,ipv6Addr,intf,bname,firstFoundTimestamp,lastActiveTimestamp,from,fwLocal:'1'};
    const current = allIPs(ipv4Addr,ipv6Addr);
    let missing = false;
    // One FireMain writer. On address takeover remove only the previous owner's matching fields.
    for (const ip of current) {
      const prior = await records.getIPOwner(ip);
      if (!prior) {
        if (await call('exists',records.getIPEntryKey(ip))) throw Error('Unrecognized address record');
        missing = true;
        continue;
      }
      if (prior===mac) continue;
      if (!isMac(prior) || await call('hget',records.getMacKey(prior),'fwLocal')!=='1')
        throw Error('Existing address record');
      const previous = records.getMacKey(prior);
      if (isIP(ip)===4) {
        await call('eval',`if redis.call('hget',KEYS[1],'ipv4Addr') == ARGV[1] then
          return redis.call('hdel',KEYS[1],'ipv4','ipv4Addr') end return 0`,1,previous,ip);
      } else {
        const addresses = JSON.parse(await call('hget',previous,'ipv6Addr') || '[]');
        await call('hset',previous,'ipv6Addr',JSON.stringify(addresses.filter(v=>v!==ip)));
      }
    }
    for (const ip of allIPs(old.ipv4Addr,prev6))
      if (ip && isIP(ip) && !current.includes(ip)) await records.deleteIPEntryIfOwner(ip,mac);

    const diff = records.mergeHosts(old,{...host,ipv6Addr:JSON.stringify(ipv6Addr)});
    if (missing || Object.keys(diff).length || now-Number(old.fwUpdated || 0)>3600) {
      await records.updateMACKey({...host,fwUpdated:now});
      await records.updateIPv4Host(host);
      await records.updateIPv6Host(host,ipv6Addr);
      // Read the current alias atomically, so a concurrent rename cannot be undone.
      await call('eval',`local alias=redis.call('hget',KEYS[1],ARGV[1])
        if alias then redis.call('hset',KEYS[2],'name',alias) end return 1`,2,names,key,mac);
    }
  }

  async function sync(lan,devices,now=Math.floor(Date.now()/1000)) {
    await claim();
    for (const d of devices) await save(d,now);
    const live = new Set(devices.map(d=>d.mac));
    await call('zremrangebyscore',active,'-inf',now-timing['host.redis.mackey.expire']);
    const recent = await records.getMACsByTime(now-7*86400,512);
    const saved = await Promise.all(recent.filter(mac=>!live.has(mac) && isMac(mac)).map(async mac=>{
      const [intf,bname,last] = await call('hmget',records.getMacKey(mac),'intf','bname','lastActiveTimestamp');
      return {o:intf===lan.uuid ? {mac,bname,lastActiveTimestamp:Number(last)} : null};
    }));
    return activeHosts(saved,now).map(h=>h.o);
  }
  return {sync,records,claim};
}

module.exports = {hostStore,names,rename,status,timing};
