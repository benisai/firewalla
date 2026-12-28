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
