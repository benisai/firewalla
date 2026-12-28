'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {measure,speed} = require(process.cwd()+'/standalone/speed');

test('bounded transfers use only Cloudflare and produce Firewalla Mbps and latency fields',async()=>{
  let elapsed = 0, uploads = 0, downloads = 0;
  const phases = [];
  const request = async (url,options)=>{
    assert.equal(new URL(url).hostname,'speed.cloudflare.com');
    assert.equal(options.redirect,'error');
    if (options.method === 'POST') {
      assert.equal(new URL(url).pathname,'/__up');
      uploads += options.body.length;
      return {status:200,body:[]};
    }
    const size = Number(new URL(url).searchParams.get('bytes'));
    downloads+=size;
    return {status:200,body:[{length:size}]};
  };
  const data = await measure(stage=>phases.push(stage),request,()=>elapsed+=1000);
  assert.deepEqual(phases,['Latency','Download','Upload']);
  assert.equal(downloads,32004000);
  assert.equal(uploads,16000000);
  assert.deepEqual(data.result,{download:256,upload:128,latency:1000,dlMbytes:32,ulMbytes:16});
  await assert.rejects(measure(()=>{},async()=>({status:200,body:[]})),/Incomplete/);
  await assert.rejects(measure(()=>{},async()=>({status:403})),/HTTP 403/);
});

test('Redis job lifecycle blocks duplicates, retains results and limits manual tests',async()=>{
  const keys = new Map(), rows = [];
  const worker = speed(async (cmd,key,...args)=>{
    switch (cmd) {
      case 'get': return keys.get(key);
      case 'set':
        assert.equal(args.at(-1),'NX');
        if (keys.has(key)) return null;
        keys.set(key,args[0]);
        return 'OK';
      case 'setex': return keys.set(key,args[1]);
      case 'del': return keys.delete(key);
      case 'zcount': return rows.length;
      case 'zadd': return rows.unshift(args[1]);
      case 'zrevrangebyscore': return rows;
      case 'zremrangebyscore': return;
      case 'expire': return assert.equal(args[0],2592000);
      default: assert.fail(cmd);
    }
  });
  assert.equal(await worker.queue(),503);
  keys.set('firewalla:standalone:speed:alive','1');
  assert.equal(await worker.queue(),202);
  assert.equal(await worker.queue(),409);
  const run = async progress=>{
    await progress('Download');
    assert.equal((await worker.read()).stage,'Download');
    return {result:{download:123}};
  };
  await worker.tick(run);
  await worker.tick(run);
  const {results,stage} = await worker.read();
  assert.equal(results.length,1);
  assert.equal(results[0].result.download,123);
  assert.equal(results[0].manual,true);
  assert.equal(stage,undefined);
  rows.length = 48;
  assert.equal(await worker.queue(),429);
});
