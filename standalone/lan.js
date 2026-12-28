'use strict';

const {randomBytes} = require('node:crypto');
const {BlockList,isIPv4} = require('node:net');
const {networkInterfaces} = require('node:os');
const {join} = require('node:path');
const {once} = require('node:events');
const express = require('express');
const transfers = require('../api/routes/ss');

const port = 8839;
const key = 'firewalla:standalone:lan-test';
const privateRanges = new BlockList();
privateRanges.addSubnet('10.0.0.0',8);
privateRanges.addSubnet('172.16.0.0',12);
privateRanges.addSubnet('192.168.0.0',16);
const local = ip=>isIPv4(ip) && privateRanges.check(ip);

// A single private, unassigned NIC is supported for the observation-only VM.
function binding(snapshot,interfaces=networkInterfaces(),now=Date.now()) {
  if (!Number.isFinite(snapshot?.observedAt) || Math.abs(now-snapshot.observedAt)>45000) return null;
  const all = snapshot.interfaces;
  const nic = all.find(i=>i.type==='lan') || (all.length===1 && all[0].type==='unassigned' && all[0]);
  if (!nic || !local(nic.ip_address) ||
      !interfaces[nic.name]?.some(i=>!i.internal && i.address===nic.ip_address)) return null;
  return {name:nic.name,ip:nic.ip_address};
}

// Isolated test-only site. No dashboard, administrator key or session cookies.
function site(token,finish,allowed=local) {
  const app = express();
  app.disable('x-powered-by');
  app.set('query parser','simple');
  const root = join(__dirname,'../api/public/ss');
  const router = express.Router();
  let owner, done = false;
  app.use((req,res,next)=>{
    const {localAddress,localPort,remoteAddress} = req.socket;
    const host = localAddress+':'+localPort;
    res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
      'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"});
    if (done || !allowed(remoteAddress) || req.headers.host!==host ||
        (owner && owner!==remoteAddress) || (req.method==='POST' && req.headers.origin!=='http://'+host))
      return res.sendStatus(403);
    next();
  });
  app.use('/'+token,router);
  router.get('/',(req,res)=>res.sendFile(join(root,'lan.html')));
  for (const file of ['lan.js','lan.css','speedtest.js','speedtest_worker.js'])
    router.get('/'+file,(req,res)=>res.sendFile(join(root,file)));
  router.post('/begin',(req,res)=>{
    if (owner) return res.sendStatus(409);
    owner = req.socket.remoteAddress;
    res.sendStatus(204);
  });
  router.use((req,res,next)=>owner ? next() : res.sendStatus(403));
  router.post('/finish',express.json({limit:'1kb'}),async (req,res)=>{
    if (done) return res.sendStatus(409);
    const {download,upload,latency,jitter,cancel} = req.body || {};
    if (cancel!==true && (![download,upload,latency,jitter].every(n=>Number.isFinite(n) && n>=0 && n<1000000)
        || !download || !upload)) return res.sendStatus(400);
    done = true;
    try {
      await finish(cancel===true ? null : {download,upload,latency,jitter,at:Date.now()});
      res.sendStatus(204);
    } catch { res.sendStatus(503); }
  });
  router.post('/empty',(req,res,next)=>{
    // Wait for the entire blob before acknowledging upload. Never buffer it.
    if (req.headers['transfer-encoding'] || Number(req.headers['content-length'])>4*1024*1024)
      return res.sendStatus(413);
    req.once('end',next);
    req.resume();
  });
  router.get('/garbage',(req,res,next)=>{
    if (req.query.ckSize!=='8') return res.sendStatus(400);
    next();
  });
  router.use(transfers);
  return app;
}

function lan(call,listen=site,resolve=binding) {
  let active;
  async function address() {
    return resolve(JSON.parse(await call('get','firewalla:standalone:network')));
  }
  async function read() {
    const [nic,job,last,error] = await Promise.all([address(),call('get',key),call('get',key+':last'),call('get',key+':error')]);
    const current = JSON.parse(job);
    const url = current?.ready && current.ip===nic?.ip && /^[a-f0-9]{48}$/.test(current.token) ?
      'http://'+current.ip+':'+port+'/'+current.token+'/' : null;
    return {nic,url,pending:!!job,last:JSON.parse(last),error};
  }
  async function queue() {
    const nic = await address();
    if (await call('get','firewalla:standalone:speed:job')) return 409;
    if (!nic || !await call('get','firewalla:standalone:speed:alive')) return 503;
    const job = {...nic,token:randomBytes(24).toString('hex'),until:Date.now()+90000};
    if (!await call('set',key,JSON.stringify(job),'EX',90,'NX')) return 409;
    await call('del',key+':error');
    return 202;
  }
  function close() {
    if (!active) return;
    clearTimeout(active.timer);
    active.server.close();
    active.server.closeAllConnections();
    active = null;
  }
  async function tick() {
    const job = JSON.parse(await call('get',key));
    if (active && active.token!==job?.token) close();
    if (!job) return;
    const nic = await address();
    if (job.ip!==nic?.ip || job.name!==nic.name || job.until<=Date.now() || !/^[a-f0-9]{48}$/.test(job.token)) {
      close();
      await call('del',key);
      return;
    }
    if (active) return;
    if (job.ready) return call('del',key);
    try {
      const app = listen(job.token,async result=>{
        if (JSON.parse(await call('get',key))?.token!==job.token) throw Error('Link expired');
        if (result) await call('setex',key+':last',86400,JSON.stringify({...result,name:job.name}));
        await call('del',key);
      });
      const server = app.listen(port,job.ip);
      server.maxConnections = 12;
      server.requestTimeout = 15000;
      active = {server,token:job.token,timer:setTimeout(close,Math.max(1,job.until-Date.now()))};
      await once(server,'listening');
      await call('set',key,JSON.stringify({...job,ready:true}),'KEEPTTL','XX');
    } catch (err) {
      close();
      await call('del',key);
      await call('setex',key+':error',30,'Could not open the test port.');
      throw err;
    }
  }
  async function cancel() {
    await call('del',key);
  }
  return {read,queue,tick,close,cancel};
}
module.exports = {lan,site,binding};
