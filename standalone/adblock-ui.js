'use strict';

// Only the authenticated API's group can connect. Repeat all validation here.
const fs = require('node:fs');
const net = require('node:net');
const {execFile} = require('node:child_process');
const {domains,single,resolverPID} = require('./adblock');
const {defaults,check,edit} = require('./dns-policy');
const stats = require('./adblock-stats');
const feeds=require('./subscriptions');
const {deviceAction} = require('../sensor/adblockCore');
const root='/etc/firewalla/adblock/';
const owner='/run/firewalla-dns-policy/owner.json';
const nativeActive=()=>fs.existsSync('/run/firewalla-dns-policy/native');
const devices=root+'devices.json';
const now=()=>Date.now()/1000;
const read=file=>fs.readFileSync(file,'utf8');

function command(m) {
  if (!m || typeof m.action!=='string') throw Error('Invalid command');
  const {action,value,mac,list,domain} = m;
  if (['family','safeSearch'].includes(action)) {
    const args=[action,mac,value];
    edit(defaults,args);
    return args;
  }
  if (action==='doh') return ['doh',require('./doh').validate(value)];
  if (['subscribe','pause','resume','refresh','unsubscribe'].includes(action)) return feeds.command(m);
  if (['enable','subscriptions','local','update','disable','apply','reset'].includes(action)) return [action];
  if (['default','protect','encrypted','device'].includes(action)) {
    const args = action==='device' ? [action,mac,value] : [action,value];
    edit(defaults,args);
    return args;
  }
  if (['add','remove','decide'].includes(action) && ['block','allow'].includes(list))
    return [action,list,single(domain)];
  throw Error('Invalid ad block action');
}

function settings() {
  const policy=fs.existsSync(devices) ? check(JSON.parse(read(devices))) : defaults;
  return {policy,active:fs.existsSync(owner),live:!!resolverPID()};
}

function listPage(list,search='',page=0) {
  if (typeof list!=='string' || typeof search!=='string' || search.length>254 ||
      !Number.isInteger(page) || page<0 || page>25000) throw Error('Invalid query');
  const query=search.toLowerCase().trim();
  let values;
  if (['allow','block','normal'].includes(list)) {
    const file=root+list+'.txt';
    const meta=fs.statSync(file,{throwIfNoEntry:false});
    if (meta?.size>24*1024*1024) throw Error('List too large');
    values=meta ? [...domains(read(file),list==='normal')] : [];
  } else {
    const item=feeds.read(root).find(s=>s.id===list);
    if (!item) throw Error('Unknown subscription');
    values=item.text.split('\n');
  }
  const filtered=query ? values.filter(name=>name.includes(query)) : values;
  return {list,page,total:values.length,matched:filtered.length,entries:filtered.slice(page*20,page*20+20)};
}

function start() {
  const db = stats.open(process.env.STATE_DIRECTORY+'/hits.sqlite');
  const history=require('./dns-history').open(process.env.STATE_DIRECTORY+'/dns.sqlite');
  let logging=false,feedStamp,subscriptions=[];
  function sources() {
    const file=fs.statSync(root+'subscriptions.json',{throwIfNoEntry:false});
    const stamp=file && file.ino+':'+file.mtimeMs;
    if (stamp!==feedStamp) {
      subscriptions=feeds.summary(feeds.read(root));
      feedStamp=stamp;
    }
    return subscriptions;
  }
  let rules,modified,capturing=false,busy=false,lastError='';
  function current() {
    const stamp=fs.statSync(root+'servers').mtimeMs;
    if (modified!==stamp) {
      rules=stats.index(read(root+'servers'));
      modified=stamp;
    }
    return rules;
  }
  function collect() {
    logging=false;
    capturing=false;
    try {
      db.prune(now());
      history.prune(now());
      const {active,live,policy}=settings();
      if (!active || !live) return;
      const plan=JSON.parse(read(owner));
      const native=nativeActive();
      const since=Math.max(fs.statSync(owner).mtimeMs,fs.statSync(devices,{throwIfNoEntry:false})?.mtimeMs||0);
      // The snapshot belongs to the unprivileged capture process.
      const fd=fs.openSync(native?'/run/firewalla-dns-native/hits.json':'/run/firewalla-zeek/flows.json',fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
      try {
        const st=fs.fstatSync(fd);
        if (!st.isFile() || st.size>16*1024*1024) return;
        const batch=JSON.parse(fs.readFileSync(fd,'utf8'));
        capturing=db.collect(batch,plan,policy,current(),native?0:Math.max(since,modified)/1000,now(),native);
        if (native) logging=history.collect(batch,plan,now());
      } finally { fs.closeSync(fd); }
    } catch (err) { if (err.code!=='ENOENT') console.error('DNS statistics:',err.message); }
  }
  const threats=feeds.threatManager(root);
  const refreshThreats=()=>threats.run();
  refreshThreats();
  setInterval(refreshThreats,60000).unref();
  function handle(m) {
    if (m?.action==='threatStatus') return threats.status();
    if (m?.action==='threatFeed' && m.feed?.action) {
      if (threats.status().busy) return {error:'A threat list update is running.'};
      threats.run(m.feed);
      return threats.status();
    }
    if (m?.action==='familyStatus') {
      const {policy}=settings();
      const family=require('./family');
      const result={native:nativeActive(),busy,lastError,updated:family.status()};
      for (const type of family.types) {
        const config=policy[type] || {default:false,devices:{}};
        result[type]={default:config.default,devices:Object.fromEntries(Object.entries(config.devices)
          .map(([mac,state])=>[mac,deviceAction(state)]))};
      }
      return result;
    }
    if (m?.action==='dohStatus') return {...require('./doh').status(),busy,lastError};
    if (m?.action==='status') {
      const {policy,active,live}=settings();
      const {mode,blocked}=current();
      const native=nativeActive();
      return {subscriptions:sources(),native,active,live,mode,blocked,capturing,busy,lastError,updated:fs.statSync(root+'normal.txt',{throwIfNoEntry:false})?.mtimeMs,
        ...policy,devices:Object.fromEntries(Object.entries(policy.devices).map(([k,v])=>[k,deviceAction(v)])),
        stats:db.summary(now(),native)};
    }
    if (['dnsLogs','dnsRetention','dnsClear'].includes(m?.action))
      return {...history.handle(m,now()),native:nativeActive(),logging,busy,lastError,mode:current().mode};
    if (m?.action==='list') return listPage(m.list,m.search,m.page);
    const args=command(m);
    if (busy) return {error:'An update is already running.'};
    if (args[0]==='reset') { db.clear(now()); return {ok:true}; }
    busy=true;
    lastError='';
    execFile('/opt/firewalla/standalone/adblock.sh',args,{timeout:180000},(err,stdout,stderr)=>{
      busy=false;
      if (err) {
        lastError='Change failed. Check the ad block service journal.';
        if (stderr.includes('Parent domain allowed')) lastError='Remove the parent allow rule in Ad Block first.';
        if (stderr.includes('Normal update failed')) lastError='Normal failed to update. Previous Normal rules retained.';
        if (['family','safeSearch'].includes(args[0])) lastError='Family policy was not applied. Check native DNS, Internet access and filter updates.';
        if (args[0]==='doh') lastError='DNS upstream change failed. Check the provider and DNS services.';
        if (args[0]==='subscribe') lastError=stderr.includes('Duplicate or too many')?
          'This URL already exists or all eight slots are in use.':'Could not add list. Check the public HTTPS URL, format and size.';
        console.error('Ad block command failed:',args[0],err.code);
      }
    });
    return {busy:true};
  }
  const server=net.createServer({allowHalfOpen:true},socket=>{
    let input='';
    socket.setTimeout(5000,()=>socket.destroy());
    socket.on('error',()=>socket.destroy());
    socket.on('data',buf=>{input+=buf; if(input.length>2048) socket.destroy();});
    socket.on('end',()=>{
      if (socket.destroyed || input.length>2048) return;
      try { socket.end(JSON.stringify(handle(JSON.parse(input)))); }
      catch { socket.end(JSON.stringify({error:'Invalid request or unavailable DNS settings.'})); }
    });
  });
  server.maxConnections=8;
  server.listen({fd:3});
  collect();
  setInterval(collect,15000);
}
module.exports={command};
if (require.main===module) start();
