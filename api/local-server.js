'use strict';
const runtime = require('../standalone/runtime');

const express = require('express');
const {readFileSync,existsSync} = require('node:fs');
const {join} = require('node:path');
const {once} = require('node:events');
const {networkInterfaces,cpus,totalmem,freemem,loadavg} = require('node:os');

// Measure aggregate busy time between readings. Load also includes queued tasks.
function resourceMonitor() {
  function ticks() {
    const cores=cpus();
    let idle=0,total=0;
    for (const {times} of cores) {
      idle+=times.idle;
      total+=Object.values(times).reduce((a,b)=>a+b,0);
    }
    return {idle,total,count:cores.length};
  }
  let previous=ticks(),cpuUsagePercent=null;
  return ()=>{
    const current=ticks(),elapsed=current.total-previous.total;
    if (current.count!==previous.count||elapsed<0) cpuUsagePercent=null;
    else if (elapsed>0) cpuUsagePercent=Math.round(100*(1-(current.idle-previous.idle)/elapsed));
    previous=current;
    let memoryFree=freemem();
    if (process.platform==='linux') {
      const available=readFileSync('/proc/meminfo','utf8').match(/^MemAvailable:\s+(\d+) kB/m);
      if (available) memoryFree=Number(available[1])*1024;
    }
    return {cpuUsagePercent,cpuCoreCount:current.count,load:loadavg(),memoryTotal:totalmem(),memoryFree};
  };
}
const {createHash, randomBytes, timingSafeEqual} = require('node:crypto');
const {identify}=require('../standalone/identity');
const {getPreferredName} = require('../util/hostNames');
const isMac = require('../net2/isMacAddress');
const ids=require('../standalone/intrusion');
const diagnostics=require('../standalone/diagnostics');
const intel=require('../standalone/protect');
const quotaCore=require('../standalone/quotas');
const qosCore=require('../standalone/qos');
const customCore = require('../standalone/custom-rules');
const groupsCore = require('../standalone/groups');
const scheduleCore = require('../alarm/ScheduleCore');
const {compile, validMac, sendDevice} = require('../standalone/policies');
const dashboard = require('./routes/dashboard');

const assets = join(__dirname, 'public/dashboard');
const idle = 30 * 60 * 1000;
const hour = 3600000;

const flows = require('../standalone/zeek/flows');

const {speed} = require('../standalone/speed');
const {quality,settings,uplinks} = require('../standalone/monitor');
const {openHistory,maxPages,interfaceTarget,chartRanges} = require('../standalone/zeek/history');

const control = process.env.FIREWALLA_DEVICE_CONTROL === '1' ? {
  state: () => JSON.parse(readFileSync('/run/firewalla-network/policies.json','utf8')),
  ownerPassword:ownerPassword=>sendDevice({ownerPassword}),
  intrusion:intrusion=>sendDevice({intrusion}),
  contain:(revision,contain)=>sendDevice({revision,contain}),
  protect:protect=>sendDevice({protect}),
  wake:wake=>sendDevice({wake}),
  budgets:(budgets,groupRevision)=>sendDevice({budgets,groupRevision}),
  quotas:(quotas,groupRevision)=>sendDevice({quotas,groupRevision}),
  qos: qos=>sendDevice({qos}),
  diagnose:diagnose=>sendDevice({diagnose}),
  rule: rule=>sendDevice({rule}),
  resetRuleStats: resetRuleStats=>sendDevice({resetRuleStats}),
  group: group=>sendDevice({group}),
  schedule: (mac,schedule) => sendDevice({mac,schedule}),
  set: (mac,blocked) => sendDevice({mac,blocked}),
  automatic: sendDevice,
  adblock: message=>sendDevice(message,'/run/firewalla-adblock-ui.sock'),
  wanState: () => {
    try {
      const {address} = JSON.parse(readFileSync('/run/firewalla-network/wan-web.json.active','utf8'));
      return {enabled:true,address};
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return {enabled:existsSync('/etc/firewalla/wan-web.enabled')};
    }
  },
  updateStatus:()=>JSON.parse(readFileSync('/var/lib/firewalla-updates/status.json','utf8')),
  softwareUpdate:action=>sendDevice('update-'+action),
  systemReboot: ()=>sendDevice("system-reboot"),
  vpnRoutes: vpnRoutes=>sendDevice({vpnRoutes}),
  wanPolicies: wanPolicies=>sendDevice({wanPolicies}),
  standby: standby=>sendDevice({standby}),
  openvpn: openvpn=>sendDevice({openvpn}),
  wgSite: wgSite=>sendDevice({wgSite}),
  wgClient: wgClient=>sendDevice({wgClient}),
  wgServer: wgServer=>sendDevice({wgServer}),
  lanServices:lanServices=>sendDevice({lanServices}),
  localDns: localDns=>sendDevice({localDns}),
  ipv6: ipv6=>sendDevice({ipv6}),
  nat: nat=>sendDevice({nat}),
  addressing: addressing=>sendDevice({addressing}),
  vlan: vlan=>sendDevice({vlan}),
  wanWeb: enabled => sendDevice(enabled ? 'wan-web-on' : 'wan-web-off'),
  quarantine: (mac,quarantined) => sendDevice({mac,quarantined})
} : null;

// Single FireApi process owns the registry and the matching session map.
// Keep the recovery credential in systemd, outside writable application state.
const deriveOwner=require('node:util').promisify(require('node:crypto').scrypt);
function administrators(digest,file) {
  const params={N:131072,r:8,p:1,maxmem:192*1024*1024};
  let checking=false;
  const db = new (require('node:sqlite').DatabaseSync)(file || ':memory:');
  db.exec('CREATE TABLE IF NOT EXISTS admins(name TEXT PRIMARY KEY, hash TEXT UNIQUE, created INTEGER, owner TEXT)');
  const bind=value=>createHash('sha256').update('Openwalla owner '+value).digest('hex');
  let binding=bind(digest);
  // Recover if the helper persisted the password just before FireApi stopped.
  db.exec('CREATE TABLE IF NOT EXISTS owner_change(previous TEXT, next TEXT)');
  const finish=()=>{
    db.prepare('UPDATE admins SET owner=? WHERE owner IN (SELECT previous FROM owner_change WHERE next=?)')
      .run(binding,binding);
    db.exec('DELETE FROM owner_change');
  };
  finish();
  db.prepare('DELETE FROM admins WHERE owner IS NOT ?').run(binding);
  const list = () => [{name:'owner',hash:digest,created:null},...db.prepare('SELECT name,hash,created FROM admins ORDER BY name').all()];
  return {
    list,
    get busy() { return checking; },
    async identify(key) {
      if (typeof key!=='string' || !key || key.length>512 || [...key].length>256) return;
      // Bound memory to one password check and keep the API responsive.
      const [,salt,expected]=digest.split(':');
      const password=!!salt;
      if (password) {
        checking=true;
        try {
          const derived=await deriveOwner(key,Buffer.from(salt,'hex'),32,params);
          if (timingSafeEqual(derived,Buffer.from(expected,'hex'))) return 'owner';
        } finally { checking=false; }
      }
      const hash=createHash('sha256').update(key).digest();
      for (const row of list()) {
        if (password && row.name==='owner') continue;
        if (timingSafeEqual(hash,Buffer.from(row.hash,'hex'))) return row.name;
      }
    },
    async changePassword(current,value,save) {
      checking=true;
      try {
        const salt=randomBytes(16);
        const hash=await deriveOwner(value,salt,32,params);
        const next='scrypt-v1:'+salt.toString('hex')+':'+hash.toString('hex');
        const target=bind(next);
        db.exec('DELETE FROM owner_change');
        db.prepare('INSERT INTO owner_change VALUES(?,?)').run(binding,target);
        if (!(await save({current,next}))?.changed) throw Error('Owner change failed');
        digest=next;
        binding=target;
        finish();
      } finally { checking=false; }
    },
    issue(name,time) {
      const key=randomBytes(32).toString('base64url');
      db.prepare('INSERT OR REPLACE INTO admins VALUES(?,?,?,?)')
        .run(name,createHash('sha256').update(key).digest('hex'),time,binding);
      return key;
    },
    remove(name) { db.prepare('DELETE FROM admins WHERE name=?').run(name); }
  };
}

function createApp({digest, adminFile, store, deviceControl = control, now = Date.now, readFlows = flows.load, history = openHistory(':memory:')}) {
  if (typeof digest!=='string' || !/^(?:scrypt-v1:[a-f0-9]{32}:)?[a-f0-9]{64}$/.test(digest)) throw Error('Invalid administrator credential');
  const app = express();
  app.disable('x-powered-by');
  app.set('query parser', false);
  const sessions = new Map();
  const accounts=administrators(digest,adminFile);
  let revision=randomBytes(16).toString('hex');
  const expired=(s,t)=>t-s.last>=idle || t-s.created>=8*hour;
  let failures = [], challenges = [];
  const ttl = 'Path=/; HttpOnly; SameSite=Strict';
  app.use((req,res,next) => {
    const host = '127.0.0.1:' + req.socket.localPort;
    res.set({
      'Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options':'nosniff',
      'Referrer-Policy':'no-referrer'
    });
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
      return res.sendStatus(403);
    if (req.method === 'POST' && (!req.is('application/json') || req.headers['x-firewalla'] !== '1'))
      return res.sendStatus(403);
    next();
  });
  app.use(express.json({limit:'64kb',inflate:false}));
  app.get('/', (req,res) => res.redirect('/dashboard/'));
  app.get('/dashboard/', (req,res) => res.sendFile(join(assets,'local.html')));
  for (const file of ['css/bootstrap.min.css','css/local.css','js/local.js'])
    app.get('/dashboard/' + file, (req,res) => res.sendFile(join(assets,file)));

  const budget=require('../standalone/budgets');
  function timeReport(state) {
    return budget.report(state.budgets||budget.empty,state.groups||groupsCore.empty,history.appMinutes,now());
  }
  // Only the LAN listener adds this header. Never accept a MAC from a requester.
  app.post('/v1/time-request',async (req,res)=>{
    const ip=req.headers['x-openwalla-lan'];
    if (!require('node:net').isIPv4(ip)||!budget.validApp(req.body?.app)) return res.sendStatus(403);
    try {
      const snapshot=currentSnapshot(await store.snapshot());
      const devices=snapshot.devices.filter(d=>d.ipv4===ip&&snapshot.interfaces.some(i=>i.uuid===d.intf&&i.type==='lan'));
      const state=deviceControl.state();
      if (devices.length!==1||!budget.eligible(state.budgets||budget.empty,state.groups||groupsCore.empty,devices[0].mac,req.body.app,now()))
        return res.sendStatus(403);
      store.alerts.request(devices[0].mac,req.body.app,now());
      res.sendStatus(202);
    } catch { res.sendStatus(503); }
  });
  app.get('/v1/time-catalog',(req,res)=>res.json(customCore.apps.catalog.apps.map(({id,name})=>({id,name}))));
  app.post('/v1/session', async (req,res) => {
    const t = now();
    failures = failures.filter(at => t - at < 60000);
    if (accounts.busy || failures.length >= 5) return res.sendStatus(429);
    let name;
    try { name=await accounts.identify(req.body?.key); }
    catch { return res.sendStatus(503); }
    if (!name) {
      failures.push(t);
      return res.sendStatus(401);
    }
    failures = [];
    const sid = randomBytes(32).toString('hex');
    for (const [id,s] of sessions) if (expired(s,t)) sessions.delete(id);
    const own=[...sessions].filter(([,s])=>s.name===name);
    if (own.length>=8) sessions.delete(own[0][0]);
    sessions.set(sid,{name,created:t,last:t});
    res.set('Set-Cookie','firewalla_session=' + sid + '; ' + ttl).sendStatus(204);
  });
  app.use((req,res,next) => {
    const sid = /(?:^|;\s*)firewalla_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    const session = sessions.get(sid);
    const t = now();
    if (!session || expired(session,t)) {
      sessions.delete(sid);
      return res.sendStatus(401);
    }
    if (req.method === 'POST') session.last = t;
    res.locals.sid = sid;
    next();
  });
  app.get('/v1/administrators',(req,res)=>{
    const current=sessions.get(res.locals.sid).name;
    const active=[...sessions.values()].filter(s=>!expired(s,now()));
    const items=accounts.list().filter(a=>current==='owner'||a.name===current)
      .map(({name,created})=>({name,created,sessions:active.filter(s=>s.name===name).length}));
    res.json({current,revision,items});
  });
  app.post('/v1/administrators',async (req,res)=>{
    const {action,name,key}=req.body||{};
    const current=sessions.get(res.locals.sid).name;
    if (action==='logoutOthers') {
      for (const [id,s] of sessions) if (s.name===current && id!==res.locals.sid) sessions.delete(id);
      return res.sendStatus(204);
    }
    if (current!=='owner') return res.sendStatus(403);
    const changing=action==='password';
    if (changing) {
      const {password,confirm}=req.body;
      if (typeof password!=='string' || password!==confirm || password===key ||
          password.length>512 || [...password].length<8 || [...password].length>256 ||
          !password.trim() || /[\x00-\x1f]/.test(password)) return res.sendStatus(400);
      if (!deviceControl?.ownerPassword) return res.sendStatus(503);
    } else if (!['create','rotate','remove','disconnect'].includes(action) ||
        typeof name!=='string'|| !/^[a-z][a-z0-9_-]{0,31}$/.test(name)||name==='owner') return res.sendStatus(400);
    const t=now();
    challenges=challenges.filter(at=>t-at<60000);
    if (accounts.busy || challenges.length>=5) return res.sendStatus(429);
    let proof;
    try { proof=await accounts.identify(key); }
    catch { return res.sendStatus(503); }
    if (!sessions.has(res.locals.sid)) return res.sendStatus(401);
    if (proof!=='owner') {
      challenges.push(t);
      return res.sendStatus(403);
    }
    if (changing) {
      if (req.body.revision!==revision) return res.sendStatus(409);
      try { await accounts.changePassword(key,req.body.password,deviceControl.ownerPassword); }
      catch { return res.sendStatus(503); }
      for (const [id,s] of sessions) if (s.name==='owner') sessions.delete(id);
      revision=randomBytes(16).toString('hex');
      return res.sendStatus(204);
    }
    const rows=accounts.list();
    const exists=rows.some(a=>a.name===name);
    if (req.body.revision!==revision || (action==='create' ? exists||rows.length>=17 : !exists))
      return res.sendStatus(409);
    let issued;
    if (action==='remove') accounts.remove(name);
    if (action==='create'||action==='rotate') issued=accounts.issue(name,t);
    for (const [id,s] of sessions) if (s.name===name) sessions.delete(id);
    revision=randomBytes(16).toString('hex');
    res.json({name,key:issued});
  });
  const resources=resourceMonitor();
  const sampleServices=require('../standalone/system-log').monitor(store.alerts?.services,store.systemUnits,now);
  app.locals.sampleServices=sampleServices;
  // This report stays available without the FireMain snapshot middleware.
  app.get('/v1/system/diagnostics',async (req,res)=>{
    try {
      const services=await sampleServices();
      const at=now();
      let snapshot,redis=false,metrics=null,disk=null,logs=null;
      try {
        const raw=await store.snapshot();
        redis=true;
        snapshot=JSON.parse(raw);
      } catch {}
      const fresh=Number.isFinite(snapshot?.observedAt) && Math.abs(at-snapshot.observedAt)<=45000;
      const links=fresh && Array.isArray(snapshot.interfaces)?snapshot.interfaces.map(i=>{
        const state=snapshot.links?.find(l=>l.name===i.name)?.state;
        return {name:i.name,type:i.type,state:['UP','DOWN','LOWERLAYERDOWN','DORMANT'].includes(state)?state:'unknown'};
      }):[];
      const capture=snapshot?.zeek?.state;
      const zeek=fresh && ['running','waiting','unavailable','stale'].includes(capture)?capture:'unknown';
      try { metrics=resources(); } catch {}
      try { disk=history.storage().disk; } catch {}
      try {
        const entries=store.alerts.services.list(at);
        const alarms=store.alerts.timeline({hours:'168',kind:'monitor'},at).events;
        for (const a of alarms) entries.push({at:a.at,name:a.device==='Zeek monitoring'?'Zeek monitoring':'FireMain observations',
          state:a.type==='LOCAL_RECOVERY'?'recovered':'unavailable'});
        logs=entries.sort((a,b)=>b.at-a.at);
      } catch {}
      res.json({at,services,logs,redis,metrics,disk,links,zeek,uptime:Math.floor(require('node:os').uptime()),
        observedAt:Number.isFinite(snapshot?.observedAt)?snapshot.observedAt:null,
        fresh,errors:fresh?snapshot.errors?.length||0:null,flowError:fresh && !!snapshot.zeek?.flowError});
    } catch { res.sendStatus(503); }
  });
  app.get('/v1/system/updates',(req,res)=>{
    try { res.json(deviceControl.updateStatus()); }
    catch { res.sendStatus(503); }
  });
  app.post('/v1/system/updates',async (req,res)=>{
    const {action,confirm}=req.body||{};
    if (confirm!==true || Object.keys(req.body).length!==2 ||
        !['check','enable','disable','apply','rollback'].includes(action)) return res.sendStatus(400);
    try {
      const state=deviceControl.updateStatus();
      if (['installing','restoring','recovery required'].includes(state.result) ||
          (action==='apply'&&!state.available) || (action==='rollback'&&state.previous==null)) return res.sendStatus(409);
      const result=await deviceControl.softwareUpdate(action);
      if (!result?.requested) return res.sendStatus(503);
      res.status(202).json({requested:true});
    } catch { res.sendStatus(503); }
  });
  // Read and acknowledge independently of FireMain so an outage remains visible.
  app.get('/v1/storage',async (req,res)=>{
    try {
      const stats=history.storage();
      let redisBytes=null;
      try {
        const memory=await store.memory?.();
        const used=/^used_memory:(\d+)/m.exec(memory);
        if (used) redisBytes=Number(used[1]);
      } catch {} // Keep local disk reporting available during Redis outages.
      res.json({...stats,redisBytes,alerts:store.alerts?.list().length??null});
    } catch { res.sendStatus(503); }
  });
  app.post('/v1/storage',(req,res)=>{
    const input=req.body;
    try {
      if (input?.action==='compact' && Object.keys(input).length===1) history.compact();
      else if (input?.action==='retention' && Object.keys(input).length===3) history.configure(input,now());
      else return res.sendStatus(400);
      res.sendStatus(204);
    } catch (err) { res.sendStatus(err instanceof RangeError?400:503); }
  });
  app.get('/v1/blocked-traffic',(req,res)=>{
    const params=new URLSearchParams(req.originalUrl.split('?').slice(1).join('?'));
    const filters=Object.fromEntries(params);
    if (params.size!==Object.keys(filters).length) return res.sendStatus(400);
    try { res.json(store.blockedTraffic(filters,now())); }
    catch(err) { res.sendStatus(err instanceof RangeError?400:503); }
  });
  app.get('/v1/security-events',(req,res)=>{
    const params=new URLSearchParams(req.originalUrl.split('?').slice(1).join('?'));
    const filters=Object.fromEntries(params);
    if (params.size!==Object.keys(filters).length) return res.sendStatus(400);
    try { res.json({...store.alerts.timeline(filters,now()),suricata:existsSync('/var/log/openwalla-suricata/eve.json')}); }
    catch(err) { res.sendStatus(err instanceof RangeError?400:503); }
  });
  app.get('/v1/notifications',(req,res)=>{
    try { res.json(store.alerts.prefs(now())); } catch { res.sendStatus(503); }
  });
  app.post('/v1/notifications',(req,res)=>{
    try { res.json(store.alerts.edit(req.body,now())); } catch { res.sendStatus(400); }
  });
  app.get('/v1/alerts',(req,res)=>{
    try { res.json(store.alerts.list()); }
    catch { res.sendStatus(503); }
  });
  app.post('/v1/alerts',(req,res)=>{
    const {id,through}=req.body || {};
    if (!Number.isSafeInteger(id) || id<1 || typeof through!=='boolean') return res.sendStatus(400);
    try { store.alerts.mark(id,through); res.sendStatus(204); }
    catch { res.sendStatus(503); }
  });
  app.post('/v1/session/logout', (req,res) => {
    sessions.delete(res.locals.sid);
    res.set('Set-Cookie','firewalla_session=; Max-Age=0; ' + ttl).sendStatus(204);
  });
  app.post('/v1/session/keepalive', (req,res) => res.sendStatus(204));
  async function ads(req,res) {
    const message = req.method==='GET' ? {action:'status'} : req.body;
    if (!message || !['status','dnsLogs','dnsRetention','dnsClear','decide','list','add','remove','default','protect','encrypted','device',
      'threatStatus','threatFeed','familyStatus','family','safeSearch','dohStatus','doh','subscribe','pause','resume','refresh','unsubscribe','subscriptions',
      'enable','disable','local','update','apply','reset'].includes(message.action) ||
      JSON.stringify(message).length>1024 || (message.action==='device' && !validMac(message.mac)))
      return res.sendStatus(400);
    try {
      const result = await deviceControl.adblock(message);
      res.status(result.error ? 400 : result.busy && req.method==='POST' ? 202 : 200).json(result);
    } catch { res.status(503).json({error:'Ad block controls unavailable. Check the local ad block service.'}); }
  }
  app.get('/v1/adblock',ads);
  app.post('/v1/adblock',ads);
  async function standby(req,res) {
    const change=req.method==='POST';
    if (change && (!req.body || typeof req.body!=='object' ||
        !Object.hasOwn(req.body,'backup') || !Object.hasOwn(req.body,'previous') ||
        Object.keys(req.body).length!==2 || ![req.body.backup,req.body.previous].every(n=>
          n===null || (typeof n==='string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(n))))) return res.sendStatus(400);
    try {
      const result=await deviceControl.standby(change?req.body:'list');
      if (result.error) return res.sendStatus(409);
      res.json(result);
    } catch { res.sendStatus(503); }
  }
  app.get('/v1/standby',standby);
  app.post('/v1/standby',standby);
  for (const feature of ['addressing','nat','ipv6','lanServices','localDns','wgServer','wgClient','wgSite','openvpn']) {
    async function editNetwork(req,res) {
      const input=req.method==='GET'?'list':req.body;
      if (req.method==='POST' && (!Number.isSafeInteger(input?.revision) ||
          Buffer.byteLength(JSON.stringify(input))>(feature==='ipv6'?12000:1024))) return res.sendStatus(400);
      try {
        const result=await deviceControl[feature](input);
        if (result.error) return res.status(409).json({error:result.error});
        res.json(result);
      } catch { res.sendStatus(503); }
    }
    app.get('/v1/'+feature,editNetwork);
    app.post('/v1/'+feature,editNetwork);
  }
  app.get('/v1/exposure',async (req,res)=>{
    const at=now();
    let nat=null,live=null,interfaces=[],traffic=null;
    try {
      const state=await deviceControl.nat('list');
      if (Array.isArray(state.links)&&Array.isArray(state.items)) nat=state;
    } catch { /* History is still useful without the network helper. */ }
    const links=nat?.links.filter(l=>!l.wanOnly)||[];
    try {
      const data=currentSnapshot(await store.snapshot());
      interfaces=data.interfaces;
      live=await archive(data);
    } catch { /* Report retained history separately from capture health. */ }
    try { traffic=history.inbound(at,interfaces,links); } catch { /* unavailable */ }
    const leases=nat?links.map(l=>require('../standalone/exposure').leases(l.lan,at)):null;
    res.json({at,capture:live?.intf.name||null,traffic,leases,
      forwards:nat?nat.items.filter(r=>r.type==='forward'):null,synced:nat?.synced??null});
  });
  app.get('/v1/vlans',async (req,res)=>{
    try { res.json(await deviceControl.vlan('list')); }
    catch { res.sendStatus(503); }
  });
  app.post('/v1/vlans',async (req,res)=>{
    if (!req.body || typeof req.body!=='object' || !Number.isInteger(req.body.revision)) return res.sendStatus(400);
    try {
      const result=await deviceControl.vlan(req.body);
      if (result.error) return res.sendStatus(409);
      res.json(result);
    } catch { res.sendStatus(503); }
  });
  app.get('/v1/wan-web',(req,res)=>{
    try { res.json(deviceControl.wanState()); }
    catch { res.sendStatus(503); }
  });
  app.post('/v1/wan-web',async (req,res)=>{
    if (typeof req.body?.enabled !== 'boolean' || Object.keys(req.body).length !== 1)
      return res.sendStatus(400);
    try { res.json(await deviceControl.wanWeb(req.body.enabled)); }
    catch { res.sendStatus(503); }
  });
  app.get('/v1/lan-test',async (req,res)=>{
    try { res.json(await store.lan.read()); }
    catch { res.sendStatus(503); }
  });
  app.post('/v1/lan-test',async (req,res)=>{
    if (req.body?.run !== true) return res.sendStatus(400);
    try { res.sendStatus(await store.lan.queue(req.body.peer)); }
    catch { res.sendStatus(503); }
  });
  app.get('/v1/speed',async (req,res)=>{
    try { res.json(await store.speed.read()); }
    catch { res.sendStatus(503); }
  });
  app.post('/v1/speed',async (req,res)=>{
    if (req.body?.run !== true) return res.sendStatus(400);
    try { res.sendStatus(await store.speed.queue()); }
    catch { res.sendStatus(503); }
  });
  app.param('uplink',async (req,res,next,name)=>{
    try {
      const snapshot = JSON.parse(await store.snapshot());
      const source = uplinks(snapshot,now()).find(i=>i.name===name);
      if (!source) return res.sendStatus(404);
      res.locals.monitor = store.forSource(source);
      next();
    } catch { res.sendStatus(503); }
  });
  const qualityPaths = ['/v1/quality','/v1/quality/interface/:uplink'];
  app.get(qualityPaths,async (req,res)=>{
    try { res.json(await (res.locals.monitor || store.quality).read()); }
    catch { res.sendStatus(503); }
  });
  app.post(qualityPaths.map(path=>path+'/run'),async (req,res)=>{
    try { res.sendStatus(await (res.locals.monitor || store.quality).queue(req.body?.target)); }
    catch { res.sendStatus(503); }
  });
  app.post(qualityPaths,async (req,res)=>{
    let config;
    try { config = settings(req.body); }
    catch { return res.sendStatus(400); }
    try { await (res.locals.monitor || store.quality).update(config); res.sendStatus(204); }
    catch { res.sendStatus(503); }
  });
  app.post('/v1/policy/preview', (req,res) => {
    try { res.json(compile(req.body)); }
    catch (err) { res.status(400).json({error:err.message}); }
  });
  function currentSnapshot(raw) {
    const data = JSON.parse(raw);
    if (!Number.isFinite(data?.observedAt) || Math.abs(now() - data.observedAt) > 45000 ||
        !Array.isArray(data.interfaces) || !Array.isArray(data.devices)) throw Error('No recent snapshot');
    return data;
  }
  // Chart endpoints need fresh interface and host membership only. Avoid the
  // per-device identity queries, policy expansion and quota scan on every chart.
  async function reportSnapshot(req,res,next) {
    try {
      const data=currentSnapshot(await store.snapshot());
      data.offlineDevices ||= [];
      res.locals.snapshot=data;
    } catch { return res.status(503).json({error:'Waiting for a recent FireMain snapshot'}); }
    next();
  }
  app.get('/v1/app-usage/:hours/:device',reportSnapshot,(req,res)=>{
    const {hours,device}=req.params,range=Number(hours);
    if (String(range)!==hours||!chartRanges.has(range)) return res.sendStatus(400);
    const target=device==='all'?null:device.toUpperCase();
    if (target&&!validMac(target)) return res.sendStatus(400);
    const at=now(),saved=history.targets(at,true);
    const {devices,offlineDevices}=res.locals.snapshot;
    if (target&&!saved.includes(target)&&![...devices,...offlineDevices].some(d=>d.mac===target))
      return res.sendStatus(404);
    res.json({...history.applications(range,target,at),saved});
  });
  app.get('/v1/traffic/:hours/:kind/:name',reportSnapshot,(req,res)=>{
    const {kind,name,hours}=req.params,range=Number(hours);
    if (String(range)!==hours||!chartRanges.has(range)) return res.sendStatus(400);
    const snapshot=res.locals.snapshot,at=now();
    const saved=history.targets(at,true);
    let target;
    if (kind==='interface') {
      const intf=snapshot.interfaces.find(i=>i.name===name);
      if (!intf) return res.sendStatus(404);
      history.recordLinks(snapshot,at);
      target=interfaceTarget(intf);
    } else if (kind==='device'&&validMac(name)) {
      target=name.toUpperCase();
      if (!saved.includes(target)&&![...snapshot.devices,...snapshot.offlineDevices].some(d=>d.mac===target))
        return res.sendStatus(404);
    } else return res.sendStatus(400);
    res.json({...history.chart(target,range,at),saved});
  });
  app.get('/v1/bandwidth/:name',reportSnapshot,(req,res)=>{
    const snapshot = res.locals.snapshot;
    if (!snapshot.interfaces.some(i=>i.name===req.params.name)) return res.sendStatus(404);
    const at = now();
    history.recordLinks(snapshot,at);
    res.json({now:at,samples:history.bandwidth(req.params.name,at)});
  });
  app.use(async (req,res,next) => {
    try {
      const [raw,names] = await Promise.all([store.snapshot(),store.names()]);
      const data=currentSnapshot(raw);
      const usage=req.path==='/dashboard/json/stats.json'?history.deviceTotals?.(now()):null;
      const services=require('../standalone/discovery').read(data.interfaces,now());
      function describe(d) {
        const info=identify(d,history.fingerprints(d.mac,now()));
        const ads=services(d);
        const name=getPreferredName({...d,...info,name:names?.[d.mac],dhcpName:d.bname,
          bonjourName:ads.find(a=>a.name&&a.service.startsWith('Bonjour'))?.name,
          modelName:ads.find(a=>a.name&&a.service.startsWith('SSDP'))?.name}) || d.mac;
        if (ads.length) {
          info.services=ads.map(a=>[a.name,a.service].filter(Boolean).join(' · '));
        }
        const totals=usage?.get(d.mac);
        return {...d,...info,name,totalDownload:totals?.download,totalUpload:totals?.upload};
      }
      const devices = data.devices.map(d=>describe({...d,macAddr:d.mac,ip:d.ipv4}));
      const offlineDevices = (data.offlineDevices || []).map(({mac,bname,lastActiveTimestamp})=>
        describe({mac,bname,lastActiveTimestamp,status:'offline',saved:true}));
      const live=new Set(devices.map(d=>d.mac));
      const pastDevices = history.targets(now()).filter(mac=>!live.has(mac));
      res.locals.snapshot = {...data,devices,offlineDevices,pastDevices,blocks:null,quarantined:null,auto:null};
      if (deviceControl && data.interfaces.some(i=>i.type === 'lan')) {
        try {
          const state = deviceControl.state();
          res.locals.snapshot.blocks = state.blocked || [];
          res.locals.snapshot.quarantined = state.quarantined || [];
          res.locals.snapshot.policies = state;
          res.locals.snapshot.quotaUsage=quotaReport(state).rows;
          res.locals.snapshot.quotaError=!!app.locals.quotaError;
          res.locals.snapshot.ipsError=!!app.locals.ipsError;
          res.locals.snapshot.idsLive=Array.isArray(app.locals.threatBatch?.attempts) && now()-lastLan<45000 &&
            data.zeek?.state==='running' && !data.zeek.flowError && data.zeek.interface===app.locals.threatBatch.interface;
          res.locals.snapshot.quotaLive=now()-lastLan<45000;
          res.locals.snapshot.catalog={...customCore.apps.catalog,...customCore.geo.catalog};
          res.locals.snapshot.appMatches=customCore.apps.describe(state.custom,state.addresses||{});
          res.locals.snapshot.auto = state.auto || {enabled:false,pending:[],approved:[]};
          const {approved,pending} = res.locals.snapshot.auto;
          res.locals.snapshot.savedNames = Object.fromEntries([...approved,...pending]
            .filter(mac=>typeof names?.[mac] === 'string' && names[mac]).map(mac=>[mac,names[mac]]));
          if (app.locals.discoveryError && state.auto?.enabled)
            res.locals.snapshot.errors = [...(data.errors || []),'New device discovery failed. Check the firewall service.'];
        } catch { /* Inactive router. Keep the rest of the dashboard available. */ }
      }
      next();
    } catch {
      res.status(503).json({error:'Waiting for a recent FireMain snapshot'});
    }
  });
  app.get('/dashboard/json/stats.json',async (req,res,next)=>{
    const custom=res.locals.snapshot.policies?.custom;
    if (custom?.items.length && store.ruleStats) {
      try {
        res.locals.snapshot.ruleStats=require('../standalone/rule-stats').report(custom,await store.ruleStats());
      } catch { /* Keep policy controls usable if statistics are unavailable. */ }
    }
    next();
  });
  app.use('/dashboard',dashboard);
  // Poll even when nobody is signed in. The runtime snapshot disappears on restart.
  let lastBatch = 0,lastLan=-Infinity;
  function quotaReport(state) {
    return quotaCore.report(state.quotas||quotaCore.empty,state.groups||groupsCore.empty,now(),history.usage);
  }
  // Reconcile independently of the dashboard. Only threshold transitions require
  // a privileged write. Both quota and group revisions protect concurrent edits.
  let updating=false;
  app.locals.syncQuotas=async ()=>{
    if (!deviceControl?.quotas || updating) return;
    updating=true;
    try {
      const state=deviceControl.state();
      const q=state.quotas||quotaCore.empty;
      const report=quotaReport(state);
      if (JSON.stringify(report.over)!==JSON.stringify(q.over))
        await deviceControl.quotas({...q,over:report.over},state.groups?.revision||0);
      app.locals.quotaError=false;
      if (deviceControl.budgets&&state.budgets) {
        try {
          const saved=budget.saved(timeReport(state));
          if (saved.rules.some((r,i)=>r.until!==state.budgets.rules[i].until)||saved.grants.length!==state.budgets.grants.length)
            await deviceControl.budgets(saved,state.groups?.revision||0);
          app.locals.timeError=false;
        } catch { app.locals.timeError=true; }
      }
    } catch { app.locals.quotaError=true; }
    finally { updating=false; }
  };
  app.locals.quotaReport=quotaReport;
  async function archive({zeek,interfaces,devices,observedAt}) {
    const intf = interfaces.find(i=>i.name === zeek?.interface);
    if (!intf || zeek?.state !== 'running' || zeek.flowError ||
        !Number.isFinite(observedAt) || Math.abs(now()-observedAt)>45000) return null;
    const batch = await readFlows();
    if (batch.interface !== intf.name || !Number.isFinite(batch.checkedAt) ||
        Math.abs(now()-batch.checkedAt)>45000) return null;
    const addresses = new Set([intf.ip_address,...(intf.ip4_addresses||[]),...(intf.ip6_addresses||[])]);
    // FireRouter's snapshot can lag behind an interface address change.
    for (const entry of networkInterfaces()[intf.name] || []) addresses.add(entry.address);
    addresses.delete(null);
    addresses.delete(undefined);
    if (batch.checkedAt > lastBatch) {
      history.ingest(batch,{...intf,addresses},devices,now());
      lastBatch = batch.checkedAt;
    }
    if (intf.type==='lan') {
      lastLan=batch.checkedAt;
      app.locals.threatBatch=batch;
    }
    return {intf,checkedAt:batch.checkedAt,addresses:[...addresses],records:batch.rows.length};
  }
  let inspecting=false;
  app.locals.inspect=async snapshot=>{
    if (!deviceControl?.contain || inspecting) return;
    inspecting=true;
    try {
      const state=deviceControl.state();
      const config=state.intrusion||ids.empty;
      app.locals.ipsError=false;
      if (config.mode==='off') return;
      snapshot.scans=ids.detect(snapshot,now());
      if (config.mode!=='prevent') return;
      snapshot.containment=ids.active(state.containment||[],now());
      const missing=snapshot.scans.filter(r=>!snapshot.containment.some(c=>ids.key(c)===ids.key(r)));
      if (!missing.length) return;
      const applied=await deviceControl.contain(config.revision,missing.map(({mac,host,port})=>({mac,host,port})));
      snapshot.containment=applied.containment;
      if (missing.some(r=>!snapshot.containment.some(c=>ids.key(c)===ids.key(r)))) throw Error('Containment capacity reached');
    } catch {
      snapshot.ipsError=app.locals.ipsError=true;
    } finally { inspecting=false; }
  };
  app.locals.collectFlows = async () => {
    history.prune(now());
    const raw = await store.snapshot();
    if (raw) {
      const snapshot = JSON.parse(raw);
      history.recordLinks(snapshot,now());
      await archive(snapshot);
    }
  };
  app.get(['/v1/flows/:target','/v1/flows/:target/:page'], async (req,res) => {
    const data = res.locals.snapshot;
    const target = req.params.target === 'self' ? 'self' : req.params.target.toUpperCase();
    const device = data.devices.find(d=>d.mac === target);
    if (target !== 'self' && !device && !data.pastDevices.includes(target)) return res.sendStatus(404);
    const index = Number(req.params.page ?? 0);
    if (!Number.isInteger(index) || index<0 || index>=maxPages) return res.sendStatus(400);
    let live;
    try { live = await archive(data); }
    catch (err) { console.error('Flow history:',err.message); }
    const page = history.page(target,index,now());
    if (!page.flows.length && !index && !page.summary?.daily.length) {
      if (!live) return res.status(503).json({error:'No stored flows yet. Waiting for fresh Zeek capture.'});
      if (device && (live.intf.type !== 'lan' || device.intf !== live.intf.uuid))
        return res.status(409).json({error:'Select the LAN interface for Zeek to see this device.'});
    }
    res.json({...page,checkedAt:live?.checkedAt,live:!!live,addresses:live?.addresses,records:live?.records});
  });
  app.get('/v1/host/all', (req,res) => res.json({hosts:res.locals.snapshot.devices}));
  app.get('/v1/system/resources',(req,res)=>{
    try { res.json(resources()); } catch { res.sendStatus(503); }
  });
  app.post('/v1/system/reboot',async (req,res)=>{
    if (req.body?.confirm!==true||Object.keys(req.body).length!==1) return res.sendStatus(400);
    try {
      const result=await deviceControl?.systemReboot?.();
      if (!result?.rebooting) return res.sendStatus(503);
      res.status(202).json({rebooting:true});
    } catch { res.sendStatus(503); }
  });
  app.get('/v1/system/status', (req,res) => {
    const {observedAt,interfaces,links,policies,zeek,errors} = res.locals.snapshot;
    res.json({observedAt,interfaces,links,policies,zeek,errors});
  });
  app.post('/v1/policy/new-devices',async (req,res) => {
    const {auto,devices,interfaces} = res.locals.snapshot;
    if (!auto) return res.sendStatus(503);
    const {enabled,known} = req.body || {};
    if (typeof enabled !== 'boolean' || !Array.isArray(known) || known.length>512 ||
        new Set(known).size!==known.length || !known.every(validMac) ||
        (!enabled && known.length) || Object.keys(req.body).length!==2) return res.sendStatus(400);
    const lan = new Set(devices.filter(d=>interfaces.some(i=>i.type==='lan' && i.uuid===d.intf)).map(d=>d.mac));
    if (enabled===auto.enabled || known.some(mac=>!lan.has(mac) || auto.pending.includes(mac)))
      return res.sendStatus(409);
    try { res.json(await deviceControl.automatic({enabled,known})); }
    catch { res.sendStatus(503); }
  });
  for (const [action,list] of [['approve','pending'],['revoke','approved']]) {
    app.post('/v1/host/:mac/'+action,async (req,res) => {
      const mac = req.params.mac.toUpperCase();
      if (!validMac(mac) || req.body?.[action]!==true || Object.keys(req.body).length!==1)
        return res.sendStatus(400);
      const {auto} = res.locals.snapshot;
      if (!auto) return res.sendStatus(503);
      if (!auto[list].includes(mac)) return res.sendStatus(404);
      if (action==='revoke' && auto.pending.length>=512) return res.sendStatus(409);
      try { res.json(await deviceControl.automatic({[action]:mac})); }
      catch { res.sendStatus(503); }
    });
  }
  function deviceAction(key,method) {
    return async (req,res) => {
      const mac = req.params.mac.toUpperCase();
      const enabled = req.body?.[key];
      if (!validMac(mac) || typeof enabled !== 'boolean' || Object.keys(req.body).length !== 1)
        return res.sendStatus(400);
      const {devices,interfaces,blocks,quarantined} = res.locals.snapshot;
      const saved = key === 'blocked' ? blocks : quarantined;
      if (!saved) return res.sendStatus(503);
      const known = devices.some(d => d.mac === mac && interfaces.some(i => i.type === 'lan' && i.uuid === d.intf));
      if (!known && (enabled || !saved.includes(mac))) return res.sendStatus(404);
      try { res.json(await deviceControl[method](mac,enabled)); }
      catch { res.sendStatus(503); }
    };
  }
  app.post('/v1/policy/intrusion',async (req,res)=>{
    const {blocks,policies}=res.locals.snapshot;
    if (!blocks || !deviceControl?.intrusion) return res.sendStatus(503);
    try { ids.check(req.body); } catch { return res.sendStatus(400); }
    if (req.body.revision!==(policies.intrusion||ids.empty).revision) return res.sendStatus(409);
    try { res.json((await deviceControl.intrusion(req.body)).intrusion); }
    catch { res.sendStatus(503); }
  });
  app.post('/v1/policy/protect',async (req,res)=>{
    const {blocks,policies}=res.locals.snapshot;
    if (!blocks || !deviceControl?.protect) return res.sendStatus(503);
    const previous=policies.protect||intel.empty;
    try { intel.check(req.body); } catch { return res.sendStatus(400); }
    if (req.body.revision!==previous.revision) return res.sendStatus(409);
    try { res.json((await deviceControl.protect(req.body)).protect); }
    catch { res.sendStatus(503); }
  });
  const waking=new Map();
  app.post('/v1/wake',async (req,res)=>{
    const {mac,lan}=req.body||{},s=res.locals.snapshot;
    const device=[...s.devices,...s.offlineDevices].find(d=>d.mac===mac);
    const intf=s.interfaces.find(i=>i.name===lan&&i.type==='lan');
    if (!validMac(mac)||!device||!intf||(device.intf&&device.intf!==intf.uuid)) return res.sendStatus(400);
    if (now()-(waking.get(mac)||0)<10000) return res.sendStatus(429);
    waking.set(mac,now());
    try { res.json(await deviceControl.wake({mac,lan})); } catch { res.sendStatus(503); }
  });
  app.get('/v1/budgets',(req,res)=>{
    const s=res.locals.snapshot.policies;
    if (!deviceControl?.budgets||!s) return res.sendStatus(503);
    res.json({...timeReport(s),pending:store.alerts.pending(now()),live:now()-lastLan<45000,error:!!app.locals.timeError});
  });
  app.post('/v1/budgets',async (req,res)=>{
    const {policies:s,auto,devices,interfaces}=res.locals.snapshot;
    if (!s||!deviceControl?.budgets) return res.sendStatus(503);
    const current=s.budgets||budget.empty,groups=s.groups||groupsCore.empty;
    const {revision,rules,id,minutes}=req.body||{};
    if (revision!==current.revision) return res.sendStatus(409);
    let next=budget.saved(timeReport(s));
    try {
      if (id!==undefined) {
        const pending=store.alerts.pending(now()).find(r=>r.id===id);
        if (!pending||![0,5,15,30,60].includes(minutes)) return res.sendStatus(400);
        if (!minutes) { store.alerts.resolve(id); return res.sendStatus(204); }
        const {mac,app}=pending;
        if (!budget.eligible(next,groups,mac,app,now())) return res.sendStatus(409);
        const until=Math.min(quotaCore.cycle('daily',now()).end,now()+minutes*60000);
        next.grants=next.grants.filter(g=>g.mac!==mac||g.app!==app);
        next.grants.push({mac,app,until});
        budget.check(next,groups);
      } else {
        const known=new Set([...auto.approved,...devices.filter(d=>interfaces.some(i=>i.type==='lan'&&i.uuid===d.intf)).map(d=>d.mac),
          ...current.rules.map(r=>r.scope)]);
        next.rules=rules.map(({scope,type,target,minutes})=>({scope,type,target,minutes,until:0}));
        budget.check(next,groups,known);
        next=budget.saved(timeReport({...s,budgets:next}));
        next.grants=next.grants.filter(g=>budget.eligible(next,groups,g.mac,g.app,now()));
      }
    } catch { return res.sendStatus(400); }
    try {
      await deviceControl.budgets(next,groups.revision);
      if (id!==undefined) store.alerts.resolve(id);
      res.sendStatus(204);
    } catch { res.sendStatus(409); }
  });
  app.post('/v1/policy/quotas',async (req,res)=>{
    const {devices,interfaces,blocks,policies,auto}=res.locals.snapshot;
    if (!blocks || !deviceControl?.quotas) return res.sendStatus(503);
    const state=policies.quotas||quotaCore.empty,groups=policies.groups||groupsCore.empty;
    if (!req.body || Object.keys(req.body).length!==2 || !Array.isArray(req.body.rules) ||
        !Number.isSafeInteger(req.body.revision)) return res.sendStatus(400);
    if (req.body.revision!==state.revision) return res.sendStatus(409);
    const known=new Set([...auto.approved,...devices.filter(d=>
      interfaces.some(i=>i.type==='lan' && i.uuid===d.intf)).map(d=>d.mac)]);
    const input={...req.body,over:{}};
    try {
      quotaCore.change(state,input,groups,known);
      input.over=quotaCore.report(input,groups,now(),history.usage).over;
    } catch { return res.sendStatus(400); }
    try { res.json((await deviceControl.quotas(input,groups.revision)).quotas); }
    catch { res.sendStatus(503); }
  });
  async function routingPolicies(req,res) {
    const vpn=req.path==='/v1/policy/vpn-routes';
    const control=vpn?deviceControl?.vpnRoutes:deviceControl?.wanPolicies;
    const {devices,interfaces,blocks,policies,auto}=res.locals.snapshot;
    if (!blocks || !control) return res.sendStatus(503);
    try {
      const current=await control('list');
      if (req.method==='GET') return res.json(current);
      if (req.body?.revision!==current.state.revision) return res.sendStatus(409);
      const known=new Set([...auto.approved,...devices.filter(d=>
        interfaces.some(i=>i.type==='lan' && i.uuid===d.intf)).map(d=>d.mac)]);
      try {
        if (vpn) require('../standalone/vpn-routing').change(current.state,req.body,policies.groups||groupsCore.empty,known);
        else require('../standalone/policy-routing').change(current.state,req.body,policies.groups||groupsCore.empty,current.vlans,known);
      } catch { return res.sendStatus(400); }
      const result=await control(req.body);
      if (result.error) return res.sendStatus(409);
      res.json(result);
    } catch { res.sendStatus(503); }
  }
  for (const path of ['/v1/policy/routes','/v1/policy/vpn-routes']) {
    app.get(path,routingPolicies);
    app.post(path,routingPolicies);
  }
  app.post('/v1/policy/qos',async (req,res)=>{
    const {devices,interfaces,blocks,policies,auto}=res.locals.snapshot;
    if (!blocks || !deviceControl?.qos) return res.sendStatus(503);
    const state=policies.qos||qosCore.empty;
    if (Number.isInteger(req.body?.revision) && req.body.revision!==state.revision) return res.sendStatus(409);
    const known=new Set([...auto.approved,...devices.filter(d=>
      interfaces.some(i=>i.type==='lan' && i.uuid===d.intf)).map(d=>d.mac)]);
    try {
      qosCore.change(state,req.body,policies.groups||groupsCore.empty,known);
      if (Buffer.byteLength(JSON.stringify({qos:req.body}))>12288) throw Error();
    } catch { return res.sendStatus(400); }
    try {
      const {qos,qosActive}=await deviceControl.qos(req.body);
      res.json({qos,qosActive});
    } catch { res.sendStatus(503); }
  });
  app.post('/v1/policy/diagnose',async (req,res)=>{
    const {blocks}=res.locals.snapshot;
    if (!blocks || !deviceControl?.diagnose) return res.sendStatus(503);
    if (!diagnostics.valid(req.body)) return res.sendStatus(400);
    try {
      const report=await deviceControl.diagnose(req.body);
      res.status(report.mismatch?409:200).json(report);
    } catch { res.sendStatus(503); }
  });
  app.post('/v1/policy/rules/reset',async (req,res)=>{
    const custom=res.locals.snapshot.policies?.custom;
    if (!custom || !deviceControl?.resetRuleStats) return res.sendStatus(503);
    const {revision,uid}=req.body||{};
    if (revision!==custom.revision) return res.sendStatus(409);
    if (typeof uid!=='string' || (uid!=='all'&&!custom.items.some(r=>r.uid===uid))) return res.sendStatus(400);
    try { res.json(await deviceControl.resetRuleStats({revision,uid})); }
    catch { res.sendStatus(503); }
  });
  app.post('/v1/policy/rules',async (req,res)=>{
    const {devices,interfaces,blocks,policies,auto}=res.locals.snapshot;
    if (!blocks || !deviceControl?.rule) return res.sendStatus(503);
    const state=policies.custom||customCore.empty;
    if (Number.isInteger(req.body?.revision) && req.body.revision!==state.revision) return res.sendStatus(409);
    const groups=policies.groups||groupsCore.empty;
    const known=new Set([...auto.approved,...devices.filter(d=>
      interfaces.some(i=>i.type==='lan' && i.uuid===d.intf)).map(d=>d.mac)]);
    try {
      // A dashboard-only upgrade can still have a pre-12E policy worker.
      const rule=req.body?.value;
      if (!policies.ruleContext && rule && (rule.schedule || rule.expiresAt ||
          (rule.scope==='firewall' && !['country','region'].includes(rule.type)))) return res.sendStatus(503);
      const next=customCore.change(state,req.body,groups,known,validMac,policies.ruleContext?.networks);
      customCore.refresh(next,{},null,now());
      customCore.expand({...next,networks:policies.ruleContext?.networks},groups,{},validMac);
    } catch { return res.sendStatus(400); }
    try { res.json((await deviceControl.rule(req.body)).custom); }
    catch { res.sendStatus(503); }
  });
  app.post('/v1/policy/groups',async (req,res)=>{
    const {devices,interfaces,blocks,policies,auto}=res.locals.snapshot;
    if (!blocks || !deviceControl?.group) return res.sendStatus(503);
    const state=policies.groups||groupsCore.empty;
    if (Number.isInteger(req.body?.revision) && req.body.revision!==state.revision) return res.sendStatus(409);
    const known=new Set([...auto.approved,...devices.filter(d=>
      interfaces.some(i=>i.type==='lan' && i.uuid===d.intf)).map(d=>d.mac)]);
    try {
      const next=groupsCore.change(state,req.body,known);
      groupsCore.evaluate(next,policies.schedules||{},now(),validMac);
      customCore.expand(policies.custom||customCore.empty,next,{},validMac);
      if (Buffer.byteLength(JSON.stringify({group:req.body}))>12288) throw Error();
    } catch { return res.sendStatus(400); }
    try { res.json((await deviceControl.group(req.body)).groups); }
    catch { res.sendStatus(503); }
  });
  app.post('/v1/host/:mac/schedule',async (req,res)=>{
    const mac=req.params.mac.toUpperCase();
    const schedule=req.body?.schedule;
    if (!validMac(mac) || schedule===undefined || Object.keys(req.body).length!==1) return res.sendStatus(400);
    try { if (schedule!==null) scheduleCore.validate(schedule); }
    catch { return res.sendStatus(400); }
    const {devices,interfaces,blocks,policies}=res.locals.snapshot;
    if (!blocks || !deviceControl?.schedule) return res.sendStatus(503);
    if (!policies?.schedules?.[mac] &&
        !devices.some(d=>d.mac===mac && interfaces.some(i=>i.type==='lan' && i.uuid===d.intf)))
      return res.sendStatus(404);
    try {
      const state=await deviceControl.schedule(mac,schedule);
      res.json({schedule:state.schedules[mac]||null,paused:state.scheduled[mac]||null});
    } catch { res.sendStatus(503); }
  });
  app.post('/v1/host/:mac/internet',deviceAction('blocked','set'));
  app.post('/v1/host/:mac/quarantine',deviceAction('quarantined','quarantine'));
  app.post('/v1/host/:mac/name', async (req,res) => {
    const mac = req.params.mac.toUpperCase();
    const name = req.body?.name;
    if (!isMac(mac) || typeof name !== 'string' || name.length > 64 || /[\x00-\x1f]/.test(name))
      return res.sendStatus(400);
    if (!res.locals.snapshot.devices.some(d=>d.mac === mac)) return res.sendStatus(404);
    try { await store.rename(mac, name.trim()); res.sendStatus(204); }
    catch { res.sendStatus(503); }
  });
  app.use((req,res) => res.sendStatus(404));
  app.use((err,req,res,next) => res.sendStatus(err.status === 413 ? 413 : 400));
  return app;
}

async function start() {
  const dir = process.env.CREDENTIALS_DIRECTORY || join(__dirname,'../.standalone');
  const digest = readFileSync(join(dir,'admin.sha256'),'utf8').trim();
  const {call} = runtime.redis();
  const {names,rename} = require('../standalone/hosts');
  const history = openHistory(process.env.STATE_DIRECTORY ? join(process.env.STATE_DIRECTORY,'flows.sqlite') : ':memory:');
  let alerts;
  try {
    alerts=require('../standalone/alerts').openAlerts(process.env.STATE_DIRECTORY ?
      join(process.env.STATE_DIRECTORY,'alerts.sqlite') : ':memory:');
  } catch (err) { console.error('Alert storage:',err.message); }
  const adminFile=join(process.env.STATE_DIRECTORY || dir,'administrators.sqlite');
  const app = createApp({digest,adminFile,history,store:{
    alerts,
    blockedTraffic:(filters,at)=>require('../standalone/blocked').query(filters,at),
    ruleStats:()=>call('get',require('../standalone/rule-stats').key),
    memory:()=>call('info','memory'),
    lan:require('../standalone/lan').lan(call),
    speed:speed(call),
    quality:quality(call),
    forSource:source=>quality(call,Date.now,source),
    snapshot:()=>call('get',runtime.config.snapshot),
    names:()=>call('hgetall',names),
    rename:(mac,name)=>rename(call,mac,name)
  }});
  const server = app.listen(runtime.config.apiPort,runtime.config.host);
  await once(server,'listening');
  let syncing = false;
  const collect = async () => {
    app.locals.collectFlows().catch(err=>console.error('Flow archive:',err.message))
      .then(()=>app.locals.syncQuotas());
    if (!control || syncing) return;
    syncing = true;
    try {
      if (control.state().auto?.enabled) await control.automatic('sync');
      app.locals.discoveryError = false;
    } catch { app.locals.discoveryError = true; }
    finally { syncing = false; }
  };
  let reading=false;
  async function pollAlerts() {
    if (reading) return;
    reading=true;
    try {
      let snapshot;
      try { snapshot=JSON.parse(await call('get',runtime.config.snapshot)); }
      catch (err) { console.error('Alert snapshot:',err.message); }
      if (snapshot?.policies) snapshot.quotaUsage=app.locals.quotaReport(snapshot.policies).rows;
      if (snapshot?.zeek?.state==='running' && !snapshot.zeek.flowError &&
          snapshot.interfaces?.some(i=>i.type==='lan' && i.name===snapshot.zeek.interface && i.name===app.locals.threatBatch?.interface))
        snapshot.threatBatch=app.locals.threatBatch;
      if (snapshot?.threatBatch) await app.locals.inspect(snapshot);
      alerts?.collect(snapshot,Date.now(),snapshot?.threatBatch?history.anomaly:null);
    } catch (err) { console.error('Alert collection:',err.message); }
    finally { reading=false; }
  }
  pollAlerts();
  app.locals.sampleServices();
  const serviceTimer=setInterval(app.locals.sampleServices,30000);
  server.once('close',()=>clearInterval(serviceTimer));
  const maintenance=setInterval(()=>{
    try { history.maintain(Date.now()); }
    catch (err) { console.error('Storage maintenance:',err.message); }
    require('../sensor/retentionCore').cleanTelemetry(call,Date.now())
      .catch(err=>console.error('Redis retention:',err.message));
  },3600000);
  server.once('close',()=>clearInterval(maintenance));
  const alarmTimer=setInterval(pollAlerts,15000);
  server.once('close',()=>{clearInterval(alarmTimer);alerts?.close();});
  const timer = setInterval(collect,15000);
  server.once('close',()=>{clearInterval(timer);history.close();});
  collect();
  console.log('FireApi http://127.0.0.1:' + server.address().port + '/dashboard/');
  return server;
}

module.exports = {createApp,start};
