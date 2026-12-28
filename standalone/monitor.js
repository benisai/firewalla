'use strict';

const {promisify} = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const {replies,getMeanMdev} = require('../sensor/pingStats');
const prefix = 'firewalla:standalone:quality:';
const targets = ['1.1.1.1','8.8.8.8'];
const defaults = {enabled:false,target:targets[0],minutes:5};
const day = 86400000;
const count = 10;

function settings(input) {
  if (typeof input?.enabled !== 'boolean' || !targets.includes(input.target) ||
      ![1,5,15].includes(input.minutes)) throw Error('Invalid monitoring settings');
  return {enabled:input.enabled,target:input.target,minutes:input.minutes};
}

function stats(stdout) {
  const data = replies(stdout).sort((a,b)=>a-b);
  const n = data.length;
  if (!new RegExp('^'+count+' packets transmitted,','m').test(stdout) || n>count)
    throw Error('Incomplete ping test');
  const [mean,mdev] = getMeanMdev(data);
  const median = n ? (data[Math.floor((n-1)/2)]+data[Math.floor(n/2)])/2 : null;
  return {latency:n ? +median.toFixed(1) : null,loss:(count-n)*10,
    mean:n ? +mean.toFixed(1) : null,variation:n ? +mdev.toFixed(1) : null};
}

async function probe(target) {
  if (!targets.includes(target)) throw Error('Unknown target');
  const args = ['-4','-n','-i','0.5','-c',String(count),'-W','1','--',target];
  try {
    const {stdout} = await exec('/usr/bin/ping',args,{timeout:12000,env:{LC_ALL:'C'}});
    return stats(stdout);
  } catch (err) {
    if (err.code === 1 && err.stdout) return stats(err.stdout);
    throw err;
  }
}

// The API only stores preferences. A separate restricted worker sends pings.
function quality(call,now=Date.now) {
  async function config() {
    const raw = await call('get',prefix+'config');
    return raw ? settings(JSON.parse(raw)) : defaults;
  }
  async function read() {
    const cfg = await config();
    const [heartbeat,rows] = await Promise.all([call('get',prefix+'alive'),
      call('zrangebyscore',prefix+cfg.target,now()-day,'+inf')]);
    return {now:now(),config:cfg,online:!!heartbeat,samples:rows.map(r=>JSON.parse(r))};
  }
  async function update(input) {
    await call('set',prefix+'config',JSON.stringify(settings(input)));
  }
  let lastKey, due = 0;
  async function tick(run=probe) {
    const cfg = await config();
    await call('setex',prefix+'alive',45,String(now()));
    const key = JSON.stringify(cfg);
    if (lastKey !== key) { due = 0; lastKey = key; }
    if (!cfg.enabled || now()<due) return;
    const at = now();
    due = at + cfg.minutes*60000;
    let sample;
    try { sample = {at,...await run(cfg.target)}; }
    catch (err) {
      console.error('Quality probe:',err.message);
      sample = {at,error:true};
    }
    const history = prefix+cfg.target;
    await call('zadd',history,at,JSON.stringify(sample));
    await call('zremrangebyscore',history,'-inf',at-day);
    await call('expire',history,86400);
  }
  return {read,update,tick};
}

function start() {
  const client = require('redis').createClient({host:'127.0.0.1',port:Number(process.env.FIREWALLA_REDIS_PORT||6379),
    enable_offline_queue:false,retry_strategy:()=>2000});
  client.on('error',err=>console.error('Local Redis:',err.message));
  const monitor = quality((cmd,...args)=>promisify(client[cmd].bind(client))(...args));
  async function loop() {
    try { await monitor.tick(); }
    catch (err) { console.error('Quality monitor:',err.message); }
    setTimeout(loop,5000);
  }
  client.once('ready',loop);
}
module.exports = {quality,stats,settings};
if (require.main === module && process.env.FIREWALLA_STANDALONE === '1') start();
