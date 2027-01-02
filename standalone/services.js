'use strict';
const fs=require('node:fs');
const {spawn,execFileSync}=require('node:child_process');
const run=(bin,...args)=>execFileSync(bin,args,{encoding:'utf8',timeout:12000,stdio:'pipe'}).trim();
const health=require('./service-health');
const services={vpn1:require('./vlan-vpn').service(1),vpn2:require('./vlan-vpn').service(2),vpn3:require('./vlan-vpn').service(3),ports:require('./port-lan'),balance:require('./balance'),pppoe:require('./pppoe'),publicip:require('./public-ip'),radius:require('./radius-local'),guest:require('./guest'),iptv:require('./iptv'),mdns:require('./lan-mdns'),time:require('./lan-time')};
const file=id=>'/etc/firewalla/service-'+id+'.json';
const dir=id=>'/run/firewalla-extra-'+id+'/';
const unit=id=>'firewalla-extra@'+id+'.service';
const read=(path,fallback)=>fs.existsSync(path)?JSON.parse(fs.readFileSync(path)):fallback;
const save=(path,value)=>require('./addressing').save(path,JSON.stringify(value));
function context() {
  const all=require('./addressing').links();
  return {backup:read('/etc/firewalla/standby.json',{})?.name,groups:read('/etc/firewalla/device-groups.json',{items:[]}).items,links:all.filter(l=>!l.wanOnly),wan:all.find(l=>l.label==='Primary WAN')?.lan};
}
function link(ctx,name) {
  const l=ctx.links.find(l=>l.lan===name);
  if (!l||!/^[a-zA-Z][a-zA-Z0-9_.-]{0,14}$/.test(name)) throw Error('Choose a routed LAN');
  return l;
}
function describe(id,ctx) {
  const svc=services[id],state=read(file(id),{revision:0,enabled:false});
  const live=read(dir(id)+'status',null);
  const fresh=live&&live.revision===state.revision&&Math.abs(Date.now()-live.checkedAt)<45000;
  return {id,...svc.form(ctx),state:svc.public?svc.public(state):state,
    status:state.enabled?(fresh?live.message:'Unavailable or stale · check the service journal'):'Off',healthy:!!(fresh&&live.healthy&&live.verified)};
}
function handle(input) {
  const ctx=context();
  if (input==='list') return {links:ctx.links.map(({lan,label,vid})=>({lan,label,vid})),services:Object.keys(services).map(id=>describe(id,ctx))};
  const {id,revision,enabled,values}=input||{};
  if (!Object.hasOwn(services,id)||typeof enabled!=='boolean'||fs.existsSync('/etc/firewalla/safeguard-checkpoint'))
    return {error:'Unsupported service or network trial in progress'};
  const svc=services[id],old=read(file(id),{revision:0,enabled:false});
  if (revision!==old.revision) return {error:'Refresh services first'};
  if (svc.inUse?.()) return {error:'Remove this VPN from fallback selections before editing'};
  let next;
  try {
    if (enabled&&['balance','pppoe'].includes(id)&&read(file(id==='balance'?'pppoe':'balance'),{})?.enabled)
      return {error:'Disable the other WAN routing mode first'};
    next={revision:revision+1,enabled,...(enabled?svc.validate(values,ctx,old,read(dir(id)+'status',{})):{})};
    if (enabled&&id==='mdns'&&!old.enabled&&['pid','socket'].some(f=>fs.existsSync('/run/avahi-daemon/'+f)))
      return {error:'A system Avahi instance already owns mDNS. Check its service and socket.'};
    if (enabled&&svc.binary&&!fs.existsSync(svc.binary)) return {error:svc.missing};
  } catch(e) {return {error:e.message};}
  const apply=s=>{
    run('/usr/bin/systemctl',s.enabled?'restart':'stop',unit(id));
    if (svc.vpn&&fs.existsSync('/run/firewalla-network/ipv6.json')) require('./ipv6').sync();
    if (!s.enabled) svc.remove?.();
  };
  save(file(id),next);
  try {apply(next);}
  catch {
    save(file(id),old);
    apply(old);
    return {error:'Service failed to start. Previous settings restored.'};
  }
  return handle('list');
}
function referenced(lan) {
  return Object.keys(services).some(id=>{
    const s=read(file(id),{});
    return s.enabled&&[s.lan,s.other].includes(lan);
  });
}
function ipt(table,op,[chain,...args]) {
  const pos=[];
  if (op==='-I'&&chain==='FIREWALLA_FWD') {
    const lines=run('/usr/sbin/iptables','-w','4','-S',chain).split('\n').filter(l=>l.startsWith('-A '));
    if (lines.at(-1)!=='-A FIREWALLA_FWD -j DROP') throw Error('Missing forwarding guard');
    pos.push(String(lines.length-(lines.at(-2)?.includes(' -j LOG ')?1:0)));
  }
  return run('/usr/sbin/iptables','-w','4','-t',table,op,chain,...pos,...args);
}
function reset(id) {
  const path=dir(id)+'rules';
  for (const [table,...args] of read(path,[]).reverse()) {
    try {ipt(table,'-C',args);} catch {continue;}
    ipt(table,'-D',args);
  }
  fs.rmSync(path,{force:true});
}
function audit() {
  const filter=[],ctx=context();
  for (const [id,svc] of Object.entries(services)) {
    const state=read(file(id),{});
    if (!state.enabled) continue;
    const live=read(dir(id)+'status',null);
    if (!live||!live.verified||live.revision!==state.revision||!(Math.abs(Date.now()-live.checkedAt)<45000))
      throw Error(id+' service unavailable or stale');
    run('/usr/bin/systemctl','is-active','--quiet',unit(id));
    for (const [table,...args] of svc.rules(state,ctx,live)) {
      if (table==='filter') filter.push(args);
      else ipt(table,'-C',args);
    }
  }
  return filter;
}
function start(id) {
  const svc=services[id],s=read(file(id),{}),ctx=context(),root=dir(id);
  if (!s.enabled) return run('/usr/bin/systemd-notify','--ready');
  for (const lan of [s.lan,s.other]) {
    const l=ctx.links.find(l=>l.lan===lan);
    if (l?.vid&&!fs.existsSync(l.root+'.ready')) throw Error('Waiting for routed VLAN '+lan);
  }
  const child=svc.launch(s,ctx,root,spawn);
  let last;
  function update() {
    const live=svc.health(s,root,run);
    live.verified=health.verify(id,s,ctx,child,run);
    live.revision=s.revision;
    live.checkedAt=Date.now();
    if (!live.verified) {
      if (last===undefined) return false;
      throw Error(id+' listener or multicast path disappeared');
    }
    const rules=svc.rules(s,ctx,live);
    if (JSON.stringify(rules)!==last) {
      reset(id);
      save(root+'rules',rules);
      for (const [table,...args] of rules) ipt(table,'-I',args);
      last=JSON.stringify(rules);
    }
    svc.ready?.(live,s);
    save(root+'status',live);
    return true;
  }
  child?.once('exit',()=>process.exit(1));
  function ready() {
    if (!update()) return setTimeout(ready,400);
    run('/usr/bin/systemd-notify','--ready');
    setInterval(update,10000);
  }
  setTimeout(ready,700);
}
module.exports={handle,link,audit,referenced};
if (require.main===module) {
  const [action,id]=process.argv.slice(2);
  if (!Object.hasOwn(services,id)) throw Error('Unknown LAN service');
  if (action==='stop') {services[id].reset?.();reset(id);}
  else start(id);
}
