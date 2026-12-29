'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {promisify} = require('node:util');
const root = process.cwd();
const {hostStore,names,rename,timing} = require(root+'/standalone/hosts');
const {attachIPv6,discover} = require(root+'/standalone/sensors');
const {arpTable} = require(root+'/net2/hostIdentity');
const lan = {name:'eth1',uuid:'lan',ip_address:'10.10.0.1',subnet:'10.10.0.1/24'};
const mac = '02:00:00:00:00:01', other = '02:00:00:00:00:02';
const ip='10.10.0.123', next='10.10.0.124';
const now=Math.floor(Date.now()/1000);
const host=(address=ip,id=mac)=>({mac:id,intf:lan.uuid,ipv4:address,ipv4Addr:address,
  firstFoundTimestamp:now,lastActiveTimestamp:now,bname:'Pixel',ipv6Addr:[]});

test('host expirations match Firewalla timing settings',()=>{
  const original = require('../net2/config.json').timing;
  for (const [key,ttl] of Object.entries(timing)) assert.equal(ttl,original[key]);
});

test('only recent LAN IPv6 neighbors attach to current devices and ARP fallback ignores other ports',()=>{
  const d=host();
  const entry = 'dev eth1 lladdr '+mac;
  attachIPv6(lan,[d],['fe80::2 '+entry+' REACHABLE','fe80::3 '+entry+' FAILED',
    'fe80::4 '+entry+' used 3/500/600 STALE','fe80::5 '+entry.replace('eth1','eth0')+' REACHABLE',
    'fe80::6 '+entry.replace(mac,other)+' REACHABLE','ff02::1 '+entry+' REACHABLE'].join('\n'));
  assert.deepEqual(d.ipv6Addr,['fe80::2']);
  const arp=arpTable('header\n'+ip+' 0x1 0x2 '+mac+' * eth1\n'+next+' 0x1 0x2 '+other+' * eth0','eth1');
  assert.deepEqual(Object.keys(arp),[mac]);
  assert.deepEqual(discover(lan,'',[],[d],now+1),[]);
});

const binary = process.env.FIREWALLA_TEST_REDIS;
test('isolated Redis preserves identity, names and activity across restart and handles address reuse',
  {skip:!binary,timeout:15000},async t=>{
    const dir = fs.mkdtempSync('/tmp/fw-redis-');
    const socket = dir+'/test.sock';
    let server,client,call;
    async function boot() {
      server=spawn(binary,['--dir',dir,'--port','0','--unixsocket',socket,'--unixsocketperm','700','--save','']);
      for(let i=0;!fs.existsSync(socket);i++) {
        if(i>100 || server.exitCode!==null) throw Error('Redis startup failed');
        await new Promise(resolve=>setTimeout(resolve,20));
      }
      client=require('redis').createClient({path:socket,enable_offline_queue:false});
      await once(client,'ready');
      call=(cmd,...args)=>promisify(client[cmd].bind(client))(...args);
      return hostStore(call);
    }
    async function stop() {
      client?.end(true);
      if(server && server.exitCode===null) {
        const exit=once(server,'exit');
        server.kill('SIGTERM');
        await exit;
      }
    }
    t.after(async()=>{await stop();fs.rmSync(dir,{recursive:true,force:true});});
    let store=await boot();
    const key='host:mac:'+mac;
    const zset='host:active:mac';
    await call('zadd',zset,1,'foreign');
    await assert.rejects(store.claim(),/Existing host index/);
    assert.equal(await call('zcard',zset),1);
    await call('del',zset);
    await call('hset',names,mac,'Office');
    const d=host();
    d.ipv6Addr=['fe80::2'];
    await store.sync(lan,[d],now);
    assert.equal(await call('hget',key,'name'),'Office');
    assert.equal(await call('hget',key,'ipv6Addr'),'["fe80::2"]');
    assert.equal(await call('hget','host:ip4:'+ip,'mac'),mac);
    assert.equal(await call('hget','host:ip6:fe80::2','mac'),mac);
    assert.equal(Number(await call('zscore',zset,mac)),now);
    for(const [k,ttl] of [[key,31536000],['host:ip4:'+ip,2592000],['host:ip6:fe80::2',345600]])
      assert.ok(Math.abs(await call('ttl',k)-ttl)<10);
    await rename(call,mac,'Bedroom');
    await call('save');
    await stop();
    store=await boot();
    assert.equal(await call('hget',key,'name'),'Bedroom');
    assert.equal(await call('hget',names,mac),'Bedroom');
    const past=await store.sync(lan,[],now+2);
    assert.equal(past[0].mac,mac);
    assert.equal(past[0].ipv4,undefined);
    assert.deepEqual(await store.sync(lan,[],now+8*86400),[]);
    const takeover=host(ip,other);
    takeover.ipv6Addr=d.ipv6Addr;
    await store.sync(lan,[takeover],now+3);
    assert.equal(await call('hget',key,'ipv4Addr'),null);
    assert.equal(await call('hget',key,'ipv6Addr'),'[]');
    const returning={...host(next),firstFoundTimestamp:now+4,lastActiveTimestamp:undefined,bname:undefined};
    await store.sync(lan,[returning,takeover],now+1900);
    assert.equal(returning.firstFoundTimestamp,now);
    assert.equal(returning.status,'idle');
    assert.equal(returning.bname,'Pixel');
    assert.equal(await call('hget','host:ip4:'+ip,'mac'),other);
    assert.equal(await call('hget','host:ip4:'+next,'mac'),mac);
    assert.equal(await call('hget','host:ip6:fe80::2','mac'),other);
    await store.sync(lan,[host()],now+2000);
    assert.equal(await call('exists','host:ip4:'+next),0);
    await rename(call,mac,'');
    assert.equal(await call('hget',key,'name'),null);
    assert.equal(await call('hget',names,mac),null);

    const memory = async()=>Number((await call('info','memory')).match(/used_memory:(\d+)/)[1]);
    const before = await memory();
    const batch = Array.from({length:512},(_,n)=>{
      const hex = n.toString(16).padStart(4,'0');
      const device=host('10.11.'+Math.floor(n/200)+'.'+(n%200+1),'02:01:00:00:'+hex.slice(0,2)+':'+hex.slice(2));
      device.ipv6Addr=['fe80:1::'+hex];
      return device;
    });
    await store.sync(lan,batch,now);
    const used = await memory()-before;
    t.diagnostic('512 dual-stack records added '+used+' Redis bytes');
    assert.equal(await call('zcard',zset),514);
    assert.equal((await store.sync(lan,[],now+5)).length,512);
    assert.ok(used>0 && used<16*1024*1024);
  });
