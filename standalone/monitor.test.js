'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {quality,stats} = require(process.cwd()+'/standalone/monitor');

test('Firewalla ping parsing excludes duplicates and separates loss from command errors',()=>{
  const summary = '10 packets transmitted, 2 received, 80% packet loss';
  const sample = stats(['reply time=5.0 ms','reply time=99 ms (DUP!)','reply time=9 ms',summary].join('\n'));
  assert.deepEqual(sample,{latency:7,mean:7,variation:2,loss:80});
  assert.equal(stats('10 packets transmitted, 0 received').loss,100);
  assert.throws(()=>stats('Permission denied'));
});

test('worker sends nothing until enabled, schedules tests and filters expired samples',async()=>{
  const keys = new Map(), samples = [];
  let now = Date.now(), probes = 0;
  const monitor = quality(async (cmd,key,...args)=>{
    switch (cmd) {
      case 'get': return keys.get(key);
      case 'set': return keys.set(key,args[0]);
      case 'del': return keys.delete(key);
      case 'setex': return keys.set(key,args[1]);
      case 'zadd': return samples.push(args);
      case 'expire': return assert.equal(args[0],86400);
      case 'zremrangebyscore': return;
      case 'zrangebyscore': return samples.filter(([at])=>at>=args[0]).map(([,body])=>body);
      default: assert.fail(cmd);
    }
  },()=>now);
  const run = async target=>{ assert.equal(target,'1.1.1.1'); probes++; return {loss:0,latency:7}; };
  await monitor.tick(run);
  assert.equal(probes,0);
  const cfg = (await monitor.read()).config;
  await monitor.update({...cfg,enabled:true});
  await monitor.tick(run);
  await monitor.tick(run);
  assert.equal(probes,1);
  assert.equal((await monitor.read()).samples[0].latency,7);
  now+=300000;
  await monitor.tick(run);
  assert.equal(probes,2);
  await monitor.update(cfg);
  now+=86401000;
  await monitor.tick(run);
  assert.equal(probes,2);
  assert.deepEqual((await monitor.read()).samples,[]);
  assert.equal(await monitor.queue('localhost'),400);
  assert.equal(await monitor.queue('1.1.1.1'),202);
  await monitor.tick(run);
  assert.equal(probes,3);
  assert.equal((await monitor.read()).pending,false);
  assert.equal((await monitor.read()).config.enabled,false);
});

for (const [role,prefix] of [['monitor','quality'],['speed','speed']])
test('packaged '+role+' worker starts idle and writes its heartbeat to local Redis',{timeout:8000},async t=>{
  const {once} = require('node:events');
  const {spawn} = require('node:child_process');
  const server = require('node:net').createServer(socket=>{
    socket.on('error',err=>{
      if (err.code !== 'ECONNRESET') throw err;
    });
    let buffer = '';
    socket.on('data',chunk=>{
      buffer += chunk;
      while (buffer.includes('\r\n')) {
        const lines = buffer.split('\r\n');
        const count = Number(lines[0].slice(1));
        if (lines.length < count*2+2) break;
        const args = lines.slice(1,1+count*2).filter((_,i)=>i%2);
        buffer = lines.slice(1+count*2).join('\r\n');
        const cmd = args[0].toLowerCase();
        if (cmd === 'info') socket.write('$0\r\n\r\n');
        else if (cmd === 'get') socket.write('$-1\r\n');
        else {
          server.emit('write',args);
          socket.write('+OK\r\n');
        }
      }
    });
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const child = spawn('bash',['standalone/start.sh',role],{
    env:{...process.env,FIREWALLA_REDIS_PORT:String(server.address().port)}
  });
  t.after(async ()=>{
    const closed = once(server,'close');
    server.close();
    child.kill();
    await closed;
  });
  const [args] = await once(server,'write');
  assert.equal(args[1],'firewalla:standalone:'+prefix+':alive');
  assert.ok(Number(args[3])>0);
});

test('DNS uses dig on Ubuntu and counts timeouts and negative answers separately from ping',async()=>{
  const {dns} = require(process.cwd()+'/standalone/monitor');
  const replies = ['NOERROR, 12','NOERROR, 0','NOERROR, 4','NXDOMAIN, 2',null];
  const run = async (file,args)=>{
    assert.equal(file,'/usr/bin/dig');
    assert.deepEqual(args,['-r','@1.1.1.1','+tries=1','+timeout=1','github.com','A']);
    const item = replies.shift();
    if (!item) throw Error('timeout');
    const [code,time] = item.split(' ');
    return {stdout:'status: '+code+' ANSWER: 1\n;; Query time: '+time+' msec'};
  };
  assert.deepEqual(await dns('1.1.1.1',run),{dnsMs:4,dnsFailures:2});
  await assert.rejects(dns('localhost',run),/Unknown resolver/);
});

test('selected uplinks require fresh addresses and matching Linux route',async()=>{
  const {uplinks,hasRoute,dns} = require(process.cwd()+'/standalone/monitor');
  const source = {name:'ens18',type:'unassigned',ip_address:'192.0.2.10'};
  const snapshot = {observedAt:1000,interfaces:[source,{...source,type:'lan'},{...source,ip_address:null}]};
  assert.deepEqual(uplinks(snapshot,1000),[source]);
  assert.deepEqual(uplinks(snapshot,48000),[]);
  const route = dev=>async (cmd,args)=>{
    assert.equal(cmd,'ip');
    assert.deepEqual(args,['-j','-4','route','get','1.1.1.1','from',source.ip_address]);
    return {stdout:JSON.stringify([{dev}])};
  };
  assert.equal(await hasRoute(source,'1.1.1.1',route('ens18')),true);
  assert.equal(await hasRoute(source,'1.1.1.1',route('ens19')),false);
  const result = await dns('1.1.1.1',async (_,args)=>{
    assert.deepEqual(args.slice(2,4),['-b',source.ip_address]);
    return {stdout:'status: NOERROR, ANSWER: 1\nQuery time: 7 msec'};
  },source.ip_address);
  assert.equal(result.dnsMs,7);
});

test('quality schedules and samples are isolated by interface and preserve default keys',async()=>{
  const keys = new Map();
  const call = async (cmd,key,...args)=>{
    if (cmd==='get' || cmd==='zrangebyscore') return keys.get(key) || (cmd==='get' ? null : []);
    if (cmd==='set') keys.set(key,args[0]);
    if (cmd==='zadd') keys.set(key,[args[1]]);
  };
  const wan = quality(call,Date.now,{name:'wan1'});
  await wan.update({enabled:true,target:'8.8.8.8',minutes:1});
  await wan.tick(async (target,source)=>({latency:source.name==='wan1'?10:20}));
  assert.equal((await wan.read()).samples[0].latency,10);
  assert.deepEqual((await quality(call).read()).samples,[]);
  assert.equal((await quality(call,Date.now,{name:'wan2'}).read()).config.enabled,false);
  assert.ok(keys.has('firewalla:standalone:quality:interface:wan1:8.8.8.8'));
});
