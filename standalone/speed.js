'use strict';

const {promisify} = require('node:util');
const {MAX_DAILY_MANUAL_TESTS,convertTestResult,parseResults} = require('../sensor/speedResults');
const host = 'speed.cloudflare.com';
const prefix = 'firewalla:standalone:speed:';
const history = prefix+'results';
const job = prefix+'job';
const alive = prefix+'alive';
const day = 86400;

// Fixed endpoints. Neither the dashboard nor Redis supplies a URL or upload content.
async function measure(progress, request = fetch, clock = ()=>performance.now()) {
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),90000);
  async function transfer(bytes,body) {
    const url = 'https://'+host+(body ? '/__up' : '/__down?bytes='+bytes);
    const result = await request(url,{method:body?'POST':'GET',body,redirect:'error',
      signal:controller.signal,headers:{'Accept-Encoding':'identity','Cache-Control':'no-store'}});
    if (result.status !== 200) throw Error('HTTP '+result.status);
    let size = 0;
    for await (const chunk of result.body) {
      size += chunk.length;
      if (size > (body ? 65536 : bytes)) throw Error('Oversized test response');
    }
    if (!body && size !== bytes) throw Error('Incomplete speed test');
  }
  async function rate(bytes,body) {
    const start = clock();
    await Promise.all(Array.from({length:4},()=>transfer(bytes,body)));
    const elapsed = clock()-start;
    if (!(elapsed>0)) throw Error('Invalid transfer time');
    return +(4*bytes*8/elapsed/1000).toFixed(2);
  }
  try {
    await progress('Latency');
    await transfer(1000);
    const timings = [];
    for (let i=0;i<3;i++) {
      const start = clock();
      await transfer(1000);
      timings.push(clock()-start);
    }
    const latency = +timings.sort((a,b)=>a-b)[1].toFixed(1);
    await progress('Download');
    const dl_speed = await rate(8000000);
    await progress('Upload');
    const ul_speed = await rate(4000000,Buffer.alloc(4000000));
    return convertTestResult({servers:[{host,sponsor:'Cloudflare',dl_speed,ul_speed,
      latency,dl_mbytes:32,ul_mbytes:16}]});
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function speed(call,now=Date.now) {
  async function read() {
    const [online,stage,rows] = await Promise.all([call('get',alive),call('get',job),
      call('zrevrangebyscore',history,'+inf',now()/1000-30*day,'LIMIT',0,30)]);
    return {online:!!online,stage,results:parseResults(rows)};
  }
  async function queue() {
    if (await call('get','firewalla:standalone:lan-test')) return 409;
    if (!await call('get',alive)) return 503;
    if (Number(await call('zcount',history,now()/1000-day,'+inf'))>=MAX_DAILY_MANUAL_TESTS) return 429;
    return await call('set',job,'Queued','EX',30,'NX') ? 202 : 409;
  }
  async function tick(run=measure) {
    // One systemd worker, serial loop. A restart cannot replay an in-progress test.
    if (await call('get',job) !== 'Queued') return;
    let result;
    try {
      const data = await run(stage=>call('setex',job,120,stage));
      result = {...data,success:true};
    } catch (err) {
      console.error('Speed test:',err.message);
      result = {success:false,err:'Test failed. Check the speed worker log.'};
    }
    const timestamp = now()/1000;
    const record = {...result,timestamp,manual:true,vendor:'cloudflare'};
    await call('zadd',history,timestamp,JSON.stringify(record));
    await call('del',job);
    await call('zremrangebyscore',history,'-inf',timestamp-30*day);
    await call('expire',history,30*day);
  }
  return {read,queue,tick};
}

function start() {
  const client = require('redis').createClient({host:'127.0.0.1',port:Number(process.env.FIREWALLA_REDIS_PORT||6379),
    enable_offline_queue:false,retry_strategy:()=>2000});
  const log = err=>console.error('Speed worker:',err.message);
  client.on('error',log);
  const call = (cmd,...args)=>promisify(client[cmd].bind(client))(...args);
  const worker = speed(call);
  const lan = require('./lan').lan(call);
  async function loop() {
    try {
      await lan.tick();
      if (!await call('get','firewalla:standalone:lan-test')) await worker.tick();
    } catch (err) { log(err); }
    setTimeout(loop,2000);
  }
  client.once('ready',()=>{
    const heartbeat = ()=>call('setex',alive,45,String(Date.now())).catch(log);
    heartbeat();
    setInterval(heartbeat,10000);
    loop();
  });
}
module.exports = {speed,measure};
if (require.main === module && process.env.FIREWALLA_STANDALONE === '1') start();
