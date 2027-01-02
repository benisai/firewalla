'use strict';

// Portable settings only. Never import a filesystem tree, Redis dump or credentials.
const fs=require('node:fs');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const policies=require('./policies');
const groups=require('./groups');
const rules=require('./custom-rules');
const ids=require('./intrusion');
const intel=require('./protect');
const quotas=require('./quotas');
const budgets=require('./budgets');
const qos=require('./qos');
const quarantine=require('./quarantine');
const hosts=require('./hosts');
const monitor=require('./monitor');
const dns=require('./dns-policy');
const ads=require('./adblock');
const doh=require('./doh');
const feeds=require('./subscriptions');
const family=require('./family');
const root='/etc/firewalla/';
const limit=64*1024*1024;
const magic=Buffer.from('FWBACK01');
const files={
  intrusion:['intrusion.json',ids.empty],protect:['protect.json',{protect:intel.empty}],budgets:['budgets.json',budgets.empty],quotas:['quotas.json',quotas.empty],manual:['policies.json',[]],blocked:['device-blocks.json',[]],
  isolated:['device-quarantine.json',[]],auto:['new-devices.json',quarantine.defaults],
  groups:['device-groups.json',groups.empty],schedules:['device-schedules.json',{}],
  rules:['custom-rules.json',{custom:rules.empty}],queue:['qos.json',qos.empty]
};
function requireValid(ok,message='Invalid backup settings') {
  if (!ok) throw Error(message);
}
const object=v=>v && Object.getPrototypeOf(v)===Object.prototype;
function exact(v,keys) {
  requireValid(object(v) && Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k)));
}
function derive(password,salt) {
  requireValid(password.length>=12 && password.length<=1024,'Use a passphrase of 12–1024 characters');
  return crypto.scryptSync(password,salt,32,{N:65536,r:8,p:1,maxmem:96*1024*1024});
}
function seal(data,password) {
  const salt=crypto.randomBytes(16), iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',derive(password,salt),iv);
  cipher.setAAD(magic);
  const bytes=Buffer.from(JSON.stringify(data));
  requireValid(bytes.length+52<=limit,'Backup exceeds 64 MiB');
  return Buffer.concat([magic,salt,iv,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);
}
function open(bytes,password) {
  requireValid(bytes.length>52 && bytes.length<=limit && bytes.subarray(0,8).equals(magic),'Unsupported backup');
  const cipher=crypto.createDecipheriv('aes-256-gcm',derive(password,bytes.subarray(8,24)),bytes.subarray(24,36));
  cipher.setAAD(magic);
  cipher.setAuthTag(bytes.subarray(-16));
  try {
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(36,-16)),cipher.final()]).toString('utf8'));
  } catch { throw Error('Wrong passphrase or damaged backup'); }
}
function checkItems(state,max,check) {
  exact(state,['items','revision']);
  requireValid(Number.isSafeInteger(state.revision) && state.revision>=0 &&
    Array.isArray(state.items) && state.items.length<=max);
  const seen=new Set();
  for (const {uid,...value} of state.items) {
    requireValid(typeof uid==='string' && /^[1-9]\d*$/.test(uid) && +uid<=state.revision && !seen.has(uid));
    seen.add(uid);
    check(value);
  }
}
function validate(data) {
  exact(data,['version','created','network','policy','names','quality','dns',...(data.version===2?['topology']:[])]);
  if (data.version===2) require('./network-recovery').check(data.topology);
  requireValid([1,2].includes(data.version) && Number.isSafeInteger(data.created) && data.created>0 &&
    data.created<=8640000000000000,'Unsupported backup version or date');
  const plan=require('../firerouter/core/ubuntu').render(data.network);
  const p=data.policy;
  if (!Object.hasOwn(p,'budgets')) p.budgets=budgets.empty;
  if (!Object.hasOwn(p,'quotas')) p.quotas=quotas.empty;
  if (!Object.hasOwn(p,'protect')) p.protect=intel.empty;
  if (!Object.hasOwn(p,'intrusion')) p.intrusion=ids.empty;
  ids.check(p.intrusion);
  exact(p,Object.keys(files));
  intel.check(p.protect);
  quotas.check(p.quotas);
  budgets.check(p.budgets,p.groups);
  quarantine.validate(p.isolated);
  quarantine.validate(p.blocked);
  exact(p.auto,['enabled','approved','pending']);
  quarantine.check(p.auto);
  let tags=groups.empty;
  checkItems(p.groups,64,({type,createTs,...value})=>{
    requireValid(type==='group' && Number.isSafeInteger(createTs));
    tags=groups.change(tags,{revision:tags.revision,uid:null,value});
  });
  const {scheduled}=groups.evaluate(p.groups,p.schedules,Date.now(),policies.validMac);
  quotas.enforce(p.quotas,p.groups,Date.now(),scheduled,{});
  checkItems(p.rules,128,()=>{});
  rules.expand(p.rules,p.groups,{},policies.validMac);
  const addresses=rules.refresh(p.rules,{},null,Date.now(),p.groups);
  const lines=rules.expand(p.rules,p.groups,addresses,policies.validMac);
  policies.combined(p.manual,p.blocked,scheduled,lines);
  qos.check(p.queue);
  qos.classes(p.queue,p.groups);
  requireValid(object(data.names));
  quarantine.validate(Object.keys(data.names),4096);
  for (const name of Object.values(data.names))
    requireValid(typeof name==='string' && name.trim() && name.length<=64 && !/[\x00-\x1f]/.test(name));
  requireValid(object(data.quality));
  for (const [key,value] of Object.entries(data.quality)) {
    requireValid(key==='default' || /^[a-zA-Z0-9_.-]{1,15}$/.test(key));
    monitor.settings(value);
  }
  const d=data.dns;
  if (d) {
    exact(d,['settings','mode','provider','allow','block','subscriptions','normal']);
    if (d.settings!==null) {
      dns.check(d.settings);
      requireValid(Object.keys(d.settings).every(k=>['default','protect','encrypted','devices',...family.types].includes(k)));
    }
    doh.validate(d.provider);
    ads.domains(d.block);
    ads.domains(d.allow);
    requireValid(typeof d.normal==='string' && (d.mode==='normal' ? !!d.normal : !d.normal));
    requireValid(Array.isArray(d.subscriptions) && d.subscriptions.length<=8 &&
      Buffer.byteLength(JSON.stringify(d.subscriptions))<=16*1024*1024);
    let total=0;
    for (const item of d.subscriptions) {
      feeds.command({action:'subscribe',name:item.name,url:item.url});
      feeds.command({action:'refresh',id:item.id});
      requireValid(typeof item.enabled==='boolean' && item.count===ads.domains(item.text,'subscription').size);
      total+=item.count;
    }
    requireValid(total<=250000);
    ads.compile(d.mode,d.normal,d.block,d.allow,d.subscriptions);
  } else requireValid(d===null);
  return plan;
}

function read(file,fallback) {
  return fs.existsSync(root+file)?fs.readFileSync(root+file,'utf8'):fallback;
}
function json(file,fallback) {
  const text=read(file);
  return text===undefined?fallback:JSON.parse(text);
}
const qualityKey=k=>'firewalla:standalone:quality:'+(k==='default'?'':'interface:'+k+':')+'config';
async function capture(call) {
  const network=json('network.json');
  const policy={};
  for (const [key,[file,fallback]] of Object.entries(files)) policy[key]=json(file,fallback);
  policy.protect=policy.protect.protect;
  policy.budgets={...policy.budgets,rules:policy.budgets.rules.map(r=>({...r,until:0})),grants:[]};
  policy.quotas={...policy.quotas,over:{}}; // counters and active periods belong to the destination
  policy.rules=policy.rules.custom; // omit learned DNS and Zeek addresses
  const quality={};
  for (const name of ['default',...Object.keys(network.interface.phy)]) {
    const raw=await call('get',qualityKey(name));
    if (raw) quality[name]=monitor.settings(JSON.parse(raw));
  }
  const servers=read('adblock/servers');
  const mode=servers?.split('\n',1)[0].slice(2);
  const data={version:2,topology:require('./network-recovery').capture(json),created:Date.now(),network,policy,quality,names:await call('hgetall',hosts.names)||{},
    dns:servers===undefined?null:{settings:json('adblock/devices.json',fs.existsSync('/run/firewalla-dns-policy/owner.json')?dns.defaults:null),mode,provider:doh.selected(servers),
      allow:read('adblock/allow.txt',''),block:read('adblock/block.txt',''),
      subscriptions:feeds.read(root+'adblock'),normal:mode==='normal'?read('adblock/normal.txt'):''}};
  validate(data);
  return data;
}

function compatible(before,next) {
  const from=validate(next),to=validate(before);
  requireValid(from.gateway===to.gateway && from.network===to.network,
    'Configure the saved LAN gateway and subnet with the router installer first');
  requireValid(!!before.dns===!!next.dns && !!before.dns?.settings===!!next.dns?.settings,
    'Match the saved Ad Block and DNS policy services before restoring');
  // Bind monitor preferences to the local roles, never to arbitrary Redis keys.
  const quality={};
  for (const role of ['default','wan','lan']) {
    const value=next.quality[from[role] || role];
    if (value) quality[to[role] || role]=value;
  }
  return {...next,network:before.network,quality};
}

async function transaction(work) {
  const undo=[];
  try { await work(fn=>undo.push(fn)); }
  catch (error) {
    let failed=false;
    for (const revert of undo.reverse()) {
      try { await revert(); } catch { failed=true; }
    }
    if (failed) throw Error('Rollback incomplete. Use the saved recovery backup from the console.',{cause:error});
    throw Error('Restore failed. Previous settings retained or reapplied.',{cause:error});
  }
}
function write(file,body,mode=0o600) {
  const tmp=root+file+'.'+crypto.randomUUID();
  try {
    fs.writeFileSync(tmp,body,{mode,flag:'wx',flush:true});
    fs.chmodSync(tmp,mode);
    fs.renameSync(tmp,root+file);
  } finally { fs.rmSync(tmp,{force:true}); }
}
function replaceFile(undo,file,body,mode) {
  const old=read(file);
  if (old===body) return;
  write(file,body,mode);
  undo(()=>old===undefined?fs.unlinkSync(root+file):write(file,old,mode));
}
function dnsPrerequisites(old,d) {
  if (!d || JSON.stringify(old)===JSON.stringify(d)) return null;
  requireValid(ads.resolverPID(),'Attach LAN DNS before restoring');
  if (!d.settings) return {};
  const owner=JSON.parse(fs.readFileSync('/run/firewalla-dns-policy/owner.json','utf8'));
  const native=fs.existsSync('/run/firewalla-dns-policy/native');
  const needsFamily=family.types.some(k=>family.needed(d.settings[k]));
  if (needsFamily) requireValid(native && owner.familyCapable && owner.bypassCapable,'Enable native family DNS first');
  return {owner,native,needsFamily};
}
async function restoreDns(undo,old,d) {
  const ready=dnsPrerequisites(old,d);
  if (!ready) return;
  const settings=d.settings;
  if (settings) {
    const {owner,native,needsFamily}=ready;
    if (needsFamily) await family.ensure(settings,owner.gateway);
    dns.install(owner,settings,old.settings,undefined,native);
    undo(()=>dns.install(owner,old.settings,settings,undefined,native));
    replaceFile(undo,'adblock/devices.json',JSON.stringify(settings));
  }
  if (old.provider!==d.provider) {
    await doh.change(d.provider);
    undo(()=>doh.change(old.provider));
  }
  const previous=read('adblock/servers');
  const servers=ads.compile(d.mode,d.normal,d.block,d.allow,d.subscriptions)+doh.upstreams(previous);
  execFileSync('/usr/sbin/dnsmasq',['--test','--conf-file=-'],{input:servers,stdio:'pipe'});
  undo(()=>ads.reload(previous));
  replaceFile(undo,'adblock/allow.txt',d.allow);
  replaceFile(undo,'adblock/block.txt',d.block);
  if (d.normal) replaceFile(undo,'adblock/normal.txt',d.normal);
  replaceFile(undo,'adblock/subscriptions.json',JSON.stringify(d.subscriptions));
  replaceFile(undo,'adblock/servers',servers,0o644);
  ads.reload(servers);
}
async function preferences(call,from,to) {
  for (const mac of new Set([...Object.keys(from.names),...Object.keys(to.names)]))
    if (from.names[mac]!==to.names[mac]) await hosts.rename(call,mac,to.names[mac] || '');
  for (const key of new Set([...Object.keys(from.quality),...Object.keys(to.quality)])) {
    if (to.quality[key]) await call('set',qualityKey(key),JSON.stringify(monitor.settings(to.quality[key])));
    else await call('del',qualityKey(key));
  }
}
async function restore(before,next,call) {
  const data=compatible(before,next);
  require('./lan-web').profile();
  await transaction(async undo=>{
    await restoreDns(undo,before.dns,data.dns);
    undo(()=>preferences(call,data,before));
    await preferences(call,before,data);
    const apply=()=>{
      const result=policies.update('reload');
      requireValid(!result.qos.enabled || result.qosActive,'Cannot activate saved queue');
    };
    // Restore files before asking the same policy engine to rebuild the old state.
    const oldManual=read('policies.json');
    undo(()=>{
      if (oldManual===undefined) write('policies.json','[]');
      try { apply(); } finally { if (oldManual===undefined) fs.unlinkSync(root+'policies.json'); }
    });
    for (const [key,[file]] of Object.entries(files)) {
      const item=data.policy[key];
      const value=key==='protect'?{protect:item}:key==='rules'?{custom:item,addresses:{}}:item;
      replaceFile(undo,file,JSON.stringify(value));
    }
    apply();
  });
}

// Use a new private regular file. Never replace a backup or follow a final symlink.
function save(path,data,password) {
  const bytes=seal(data,password);
  const fd=fs.openSync(path,'wx',0o600);
  try {
    fs.writeFileSync(fd,bytes);
    fs.fsyncSync(fd);
    if (process.env.SUDO_UID && process.getuid()===0)
      fs.fchownSync(fd,Number(process.env.SUDO_UID),Number(process.env.SUDO_GID));
  } finally { fs.closeSync(fd); }
}
function load(path,password) {
  const fd=fs.openSync(path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try {
    const st=fs.fstatSync(fd);
    requireValid(st.isFile() && st.size<=limit,'Expected a regular backup up to 64 MiB');
    const bytes=Buffer.alloc(st.size);
    for (let offset=0;offset<bytes.length;) {
      const n=fs.readSync(fd,bytes,offset,bytes.length-offset,null);
      requireValid(n,'Short backup read');
      offset+=n;
    }
    return open(bytes,password);
  } finally { fs.closeSync(fd); }
}
function saveVerified(path,data,password) {
  save(path,data,password);
  const saved=load(path,password);
  requireValid(JSON.stringify(saved)===JSON.stringify(data),'Backup readback failed');
}
function recoveryPlan(before,next) {
  const mapped=compatible(before,next);
  const changes=[];
  for (const key of Object.keys(files))
    if (!require('node:util').isDeepStrictEqual(before.policy[key],mapped.policy[key])) changes.push(key);
  for (const key of ['names','quality','dns'])
    if (!require('node:util').isDeepStrictEqual(before[key],mapped[key])) changes.push(key);
  return 'Compatible settings. Changed sections: '+(changes.join(', ')||'none')+
    '. Network, credentials and VPN profiles stay on this router.';
}
function summary(data) {
  const {wan,lan,gateway,network}=validate(data);
  const p=data.policy;
  return [new Date(data.created).toISOString(), 'WAN '+wan+', LAN '+lan+' '+gateway+' ('+network+')',
    Object.keys(data.names).length+' names, '+p.groups.items.length+' groups, '+p.rules.items.length+
    ' custom rules, '+p.manual.length+' manual policies, '+Object.keys(p.schedules).length+' schedules',
    p.blocked.length+' internet blocks, '+p.isolated.length+' quarantines, '+p.auto.pending.length+
    ' pending, automatic quarantine '+(p.auto.enabled?'on':'off')+', QoS '+(p.queue.enabled?'on':'off'),
    'Ad Block '+(data.dns?.mode || 'absent')+', DoH '+(data.dns?.provider || 'off')].join('\n');
}
async function main(action,path,extra) {
  const topology=['--network-preview','--restore-network','--restore-services'].includes(action);
  const restoring=action==='--restore'||action==='--recovery-check';
  const password=fs.readFileSync(0,'utf8');
  const next=action==='--backup'?null:load(path,password);
  if (next) console.log(summary(next),next.version===2?'· network v2 available via --network-preview':'· v1');
  if (restoring && next.policy.intrusion.revision)
    requireValid(fs.existsSync('/opt/firewalla/standalone/intrusion.js'),'Install --intrusion before restoring IDS settings');
  if (restoring && next.policy.protect.revision)
    requireValid(fs.existsSync('/opt/firewalla/standalone/protect.js'),'Install --protect before restoring threat intelligence');
  if (restoring && next.policy.budgets.rules.length)
    requireValid(fs.existsSync('/opt/firewalla/standalone/budgets.js'),'Install --phase13 before restoring time budgets');
  if (restoring && next.policy.quotas.rules.length)
    requireValid(fs.existsSync('/opt/firewalla/standalone/quotas.js'),'Install --quotas before restoring data limits');
  if (restoring && next.policy.rules.items.some(rules.geo.managed))
    requireValid(fs.existsSync('/opt/firewalla/standalone/geo.js'),'Install --regions before restoring geographic rules');
  if (action==='--verify-backup') return;
  requireValid(action==='--backup' || restoring || topology);
  if (topology&&next.version!==2) throw Error('Network recovery requires a version 2 backup');
  if (action==='--restore') {
    console.log('Replace device, policy, DNS and monitor settings? This can disconnect LAN devices.');
    const tty=fs.openSync('/dev/tty','r+');
    const answer=Buffer.alloc(128);
    try {
      fs.writeSync(tty,'Type RESTORE to continue: ');
      requireValid(answer.toString('utf8',0,fs.readSync(tty,answer)).trim()==='RESTORE','Cancelled');
    } finally { fs.closeSync(tty); }
  }
  // flock locks the shared open file description. Keep the descriptors until exit.
  for (const file of topology?['/run/firewalla-policy.lock']:['/run/firewalla-policy.lock','/run/firewalla-dns.lock',root+'adblock/update.lock']) {
    if (file.startsWith(root) && !fs.existsSync(root+'adblock')) continue;
    const fd=fs.openSync(file,'a',0o600);
    execFileSync('/usr/bin/flock',['-w','15','3'],{stdio:['ignore','ignore','inherit',fd]});
  }
  process.on('SIGHUP',()=>{});
  process.on('SIGINT',()=>console.error('Wait for the configuration operation to finish.'));
  if (topology) return require('./network-recovery').recover(action,next,extra,transaction);
  const {client,call}=require('./runtime').redis();
  try {
    if (!client.ready) await require('node:events').once(client,'ready',{signal:AbortSignal.timeout(8000)});
    const before=await capture(call);
    if (!next) {
      saveVerified(path,before,password);
      console.log(summary(before)+'\nSaved '+path);
      return;
    }
    const plan=recoveryPlan(before,next);
    dnsPrerequisites(before.dns,next.dns);
    require('./lan-web').profile();
    console.log(plan);
    if (action==='--recovery-check') return;
    const recovery=path+'.before-'+Date.now()+'.fwb';
    saveVerified(recovery,before,password);
    console.log('Recovery copy saved with the same passphrase at '+recovery);
    await restore(before,next,call);
    console.log('Settings restored. Refresh the dashboard. Network and management access settings unchanged.');
  } finally { client.end(true); }
}
module.exports={saveVerified,recoveryPlan,seal,open,validate,compatible,capture,restore,transaction,preferences,save,load,summary};
if (require.main===module) main(...process.argv.slice(2)).catch(err=>{
  console.error(err.message,err.cause?.message || '');
  process.exitCode=1;
});
