'use strict';
const runtime = require('./runtime');

const {promisify} = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const {replies,getMeanMdev,dnsArgs,dnsTime} = require('../sensor/pingStats');
const root = 'firewalla:standalone:quality:';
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

async function ping(target,bindIP) {
  const args = ['-4','-n',...(bindIP ? ['-I',bindIP] : []),'-i','0.5','-c',String(count),'-W','1','--',target];
  try {
    const {stdout} = await exec('/usr/bin/ping',args,{timeout:12000,env:{LC_ALL:'C'}});
    return stats(stdout);
  } catch (err) {
    if (err.code === 1 && err.stdout) return stats(err.stdout);
    throw err;
  }
}

async function dns(target,run=exec,bindIP) {
  if (!targets.includes(target)) throw Error('Unknown resolver');
  const times = [];
  for (let i=0;i<5;i++) {
    try {
      const {stdout} = await run('/usr/bin/dig',['-r',...dnsArgs(target,'github.com',1,bindIP),'A'],
        {timeout:2500,env:{LC_ALL:'C'}});
      const ms = dnsTime(stdout);
      if (ms!==null && /status: NOERROR,/.test(stdout) && /ANSWER: [1-9]/.test(stdout)) times.push(ms);
    } catch (err) {
      if (err.code==='ENOENT' || err.code==='EACCES') throw err;
    }
  }
  times.sort((a,b)=>a-b);
  const n = times.length;
  return {dnsMs:n ? (times[Math.floor(n/2)]+times[Math.floor((n-1)/2)])/2 : null,dnsFailures:5-n};
}

function uplinks(snapshot,now=Date.now()) {
  if (!Number.isFinite(snapshot?.observedAt) || Math.abs(now-snapshot.observedAt)>45000) return [];
  return snapshot.interfaces.filter(i=>['wan','unassigned'].includes(i.type) &&
    /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,14}$/.test(i.name) && require('node:net').isIPv4(i.ip_address));
}

async function hasRoute(source,target,run=exec) {
  try {
    const {stdout} = await run('ip',['-j','-4','route','get',target,'from',source.ip_address],{timeout:2000});
    return JSON.parse(stdout)[0]?.dev === source.name;
  } catch { return false; }
}

async function probe(target,source) {
  if (!targets.includes(target)) throw Error('Unknown target');
  // Binding a source IP alone does not guarantee the kernel chose that uplink.
  if (source && !await hasRoute(source,target)) return {routeError:true};
  const ip = source?.ip_address;
  const [icmp,lookup] = await Promise.allSettled([ping(target,ip),dns(target,exec,ip)]);
  return {...(icmp.status==='fulfilled' ? icmp.value : {error:true}),
    ...(lookup.status==='fulfilled' ? lookup.value : {dnsError:true})};
}

// Both manual and scheduled tests run in the Ubuntu worker.
function quality(call,now=Date.now,source) {
  const prefix = source ? root+'interface:'+source.name+':' : root;
  async function config() {
    const raw = await call('get',prefix+'config');
    return raw ? settings(JSON.parse(raw)) : defaults;
  }
  async function read() {
    const cfg = await config();
    const [heartbeat,manual,rows] = await Promise.all([call('get',root+'alive'),
      call('get',prefix+'manual'),
      call('zrangebyscore',prefix+cfg.target,now()-day,'+inf')]);
    return {now:now(),config:cfg,pending:!!manual,online:!!heartbeat,samples:rows.map(r=>JSON.parse(r))};
  }
  async function update(input) {
    await call('set',prefix+'config',JSON.stringify(settings(input)));
  }
  async function queue(target) {
    if (!targets.includes(target)) return 400;
    const cfg = await config();
    if (cfg.enabled && cfg.target!==target) return 409;
    if (!await call('get',root+'alive')) return 503;
    if (!await call('set',prefix+'manual',target,'EX',45,'NX')) return 409;
    if (!cfg.enabled && cfg.target!==target) await update({...cfg,target});
    return 202;
  }
  let lastKey, due = 0;
  async function tick(run=probe) {
    const cfg = await config();
    await call('setex',root+'alive',45,String(now()));
    const key = JSON.stringify(cfg);
    if (lastKey !== key) { due = 0; lastKey = key; }
    const manual = await call('get',prefix+'manual');
    if (!manual && (!cfg.enabled || now()<due)) return;
    const target = targets.includes(manual) ? manual : cfg.target;
    const at = now();
    if (cfg.enabled && at>=due) due = at + cfg.minutes*60000;
    let sample;
    try { sample = {at,...await run(target,source)}; }
    catch (err) {
      console.error('Quality probe:',err.message);
      sample = {at,error:true};
    }
    // Reuse FireRouter's per-target threshold on the existing opt-in probes only.
    if (source?.type === 'wan' && Number.isFinite(sample.loss)) {
      const received = Math.round(count * (100 - sample.loss) / 100);
      sample.ping = require('../firerouter/sensors/wan_probe').pingPassed(received,count);
      sample.pingReplied = received > 0;
    }
    const history = prefix+target;
    await call('zadd',history,at,JSON.stringify(sample));
    await call('zremrangebyscore',history,'-inf',at-day);
    await call('expire',history,86400);
    if (manual) await call('del',prefix+'manual');
  }
  return {read,update,tick,queue};
}

function start() {
  const {client,call} = runtime.redis();
  const monitor = quality(call);
  const workers = new Map();
  async function pollSources() {
    const sources = uplinks(JSON.parse(await call('get',runtime.config.snapshot)));
    const keys = sources.map(i=>i.name+'/'+i.ip_address);
    for (const key of workers.keys()) if (!keys.includes(key)) workers.delete(key);
    await Promise.all(sources.map((source,i)=>{
      const key = keys[i];
      if (!workers.has(key)) workers.set(key,quality(call,Date.now,source));
      return workers.get(key).tick();
    }));
  }
  async function loop() {
    const results = await Promise.allSettled([monitor.tick(),pollSources()]);
    for (const r of results) if (r.status==='rejected') console.error('Quality monitor:',r.reason.message);
    setTimeout(loop,5000);
  }
  client.once('ready',loop);
}
module.exports = {quality,stats,settings,ping,dns,uplinks,hasRoute};
if (require.main === module && process.env.FIREWALLA_STANDALONE === '1') start();
