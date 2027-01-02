'use strict';

const fs=require('node:fs');
const {execFile,execFileSync}=require('node:child_process');
const {isIPv4}=require('node:net');
const core=require('../firerouter/core/standby');
const routing=require('./routed-lan');
const {replies}=require('../sensor/pingStats');
const dir='/run/firewalla-network/';
const file='/etc/firewalla/standby.json',live=dir+'standby.json',health=dir+'wan-health.json';
const journal=dir+'standby-route.json',unit='firewalla-standby.service';
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const optional=f=>fs.existsSync(f)?read(f):null;
function save(f,value,mode=0o600) {
  fs.writeFileSync(f+'.new',JSON.stringify(value),{mode,flush:true});
  fs.renameSync(f+'.new',f);
}
const run=(cmd,...args)=>execFileSync(cmd,args,{encoding:'utf8',timeout:20000});
const ip=(...args)=>run('/usr/sbin/ip','-4',...args);
const system=(...args)=>run('/usr/bin/systemctl',...args,unit);
const main=()=>require('../firerouter/core/ubuntu').render(read('/etc/firewalla/network.json'));
const wired=name=>core.nameOK(name) && fs.existsSync('/sys/class/net/'+name+'/device') &&
  !fs.existsSync('/sys/class/net/'+name+'/wireless');
function inventory() {
  const links=JSON.parse(run('/usr/sbin/ip','-j','address','show'));
  for (const l of links) l.wired=wired(l.ifname);
  return links;
}
function tagged(online) {
  if (online) return fs.readdirSync(dir).filter(f=>/^vlan-[1-9]\d{0,3}\.ready$/.test(f)).map(f=>{
    const {v,wan}=read(dir+f.replace('.ready','.active'));
    return require('../firerouter/core/vlan_lan').plan(v,wan);
  });
  const state=optional('/etc/firewalla/vlans.json');
  if (!state) return [];
  return require('../firerouter/core/vlan_lan').validate(state,'uplink',[]);
}
function handle(request) {
  const plan=main();
  require('./lan-web').profile();
  const config=optional(file);
  const candidates=config?[]:core.candidates(plan,inventory(),routing.routes(),[plan.network,...tagged(false).map(p=>p.network)]);
  if (request==='list') return {primary:plan.wan,backup:config?.name||null,candidates,health:optional(health)};
  if (fs.existsSync('/etc/firewalla/safeguard-checkpoint') || !request || Object.keys(request).length!==2 ||
      request.previous!==(config?.name||null)) return {error:'refresh'};
  if (request.backup===null && config) {
    if (optional('/etc/firewalla/service-balance.json')?.enabled) return {error:'Disable weighted WAN routing first'};
    if (require('./addressing').referenced(config.name) || require('./nat').referenced(config.name)) return {error:'route'};
    system('stop');
    if (fs.existsSync(live)||fs.existsSync(journal)) throw Error('Standby cleanup incomplete');
    fs.unlinkSync(file);
  } else {
    const match=candidates.find(c=>c.name===request.backup);
    if (config || !match) return {error:'invalid'};
    const value={primary:plan.wan,name:match.name,mac:match.mac};
    save(file,value);
    try {
      system('start');
      system('is-active','--quiet');
      if (!fs.existsSync(live)) throw Error('Standby startup failed');
    } catch (err) {
      system('stop');
      if (!fs.existsSync(live) && !fs.existsSync(journal)) fs.unlinkSync(file);
      throw err;
    }
  }
  return handle('list');
}

// Use FireRouter's forwarding rules and reverse exactly the owned NAT rows.
function firewall(lans,name,open,ops=routing,hostNetwork=null) {
  const {filter,nat}=core.extra(lans,name);
  if (hostNetwork) filter.push(...core.host(hostNetwork,name));
  const done=[];
  try {
    for (const args of nat) {
      ops.nat({nat:args},open?'-A':'-D');
      done.push(args);
    }
    ops.filter({filter},open);
  } catch(err) {
    for (const args of done.reverse()) ops.nat({nat:args},open?'-D':'-A');
    throw err;
  }
}
function vlan(p,open) {
  const active=optional(live);
  if (active) firewall([{lan:p.lan,network:p.network}],active.name,open);
}

// Never edit networkd defaults. First preserve all more specific main
// routes, then redirect default traffic except replies from the primary IP.
function overlay({name,gateway,source}) {
  if (!core.nameOK(name)||!isIPv4(gateway)||!(source===null||isIPv4(source))) throw Error('Invalid uplink');
  return [
    ['route','default','via',gateway,'dev',name,'table','30811','proto','196'],
    ['rule','priority','30810','lookup','main','suppress_prefixlength','0'],
    ['rule','priority','30811',...(source?['not','from',source]:[]),'lookup','30811']
  ];
}
function controller(exec=ip,path=journal,layout=overlay,table=30811) {
  const list=()=>JSON.parse(exec('-j','rule','show')).filter(r=>[table-1,table].includes(r.priority));
  const routes=()=>JSON.parse(exec('-j','route','show','table','all')).filter(r=>Number(r.table)===table);
  function free() {
    if (list().length || routes().length) throw Error('Routing table or priority already in use: '+table);
  }
  function reset() {
    const old=optional(path);
    if (!old) return;
    const rows=layout(old);
    while (old.count) {
      const [kind,...args]=rows[old.count-1];
      // A disappearing NIC may already have removed its route. Only undo
      // exact matches, never flush a table or delete by priority alone.
      const exists=()=>kind==='route'?routes().some(r=>r.dev===old.name && r.gateway===old.gateway &&
        (!old.prefixes || (r.dst==='default'?'0.0.0.0/0':r.dst)===args[1].replace(/\/32$/,''))):
        list().some(r=>r.priority===Number(args[args.indexOf('priority')+1]));
      if (exists()) exec(kind,'del',...args);
      old.count--;
      save(path,old);
    }
    fs.unlinkSync(path);
  }
  function route(next) {
    const old=optional(path);
    if (old && next && !old.prefixes && old.count===3 && ['name','gateway','source'].every(k=>old[k]===next[k]) &&
        list().length===2 && routes().some(r=>r.gateway===next.gateway && r.dev===next.name)) return;
    reset();
    if (!next) return;
    free();
    let count=0;
    try {
      for (const [kind,...args] of layout(next)) {
        save(path,{...next,count:++count});
        exec(kind,'add',...args);
      }
    } catch(err) { reset(); throw err; }
  }
  return {route,free,reset};
}
const {route,free,reset}=controller();

function lifecycle(open) {
  if (!open) {
    reset();
    require('./policy-routing').runtime(controller).reset();
  }
  const config=optional(open?file:live);
  if (!config) return;
  const plan=main();
  if (!core.nameOK(config.name)||[plan.lan,plan.wan].includes(config.name)||config.primary!==plan.wan)
    throw Error('Invalid standby profile');
  if (open) {
    if (fs.existsSync(live)) throw Error('Standby already active');
    free();
    routing.guards();
    require('./lan-web').profile();
    const link=inventory().find(l=>l.ifname===config.name);
    if (!link?.wired || link.master || link.address!==config.mac) throw Error('Backup NIC changed');
  }
  const lans=[plan,...tagged(true)];
  firewall(lans,config.name,open,routing,plan.network);
  if (open) {
    try { save(live,config,0o644); }
    catch(err) { firewall(lans,config.name,false,routing,plan.network); throw err; }
  } else {
    fs.unlinkSync(live);
    fs.rmSync(health,{force:true});
  }
}
function ping(name,target) {
  return new Promise(resolve=>execFile('/usr/bin/ping',['-4','-n','-I',name,'-c','1','-W','2',target],
    {timeout:3500,env:{LC_ALL:'C'}},(err,stdout)=>resolve(!err && replies(stdout).length>0)));
}
async function probe(name) {
  return core.passed(await Promise.all(['1.1.1.1','8.8.8.8'].map(target=>ping(name,target))));
}
async function watch() {
  const {primary,name,mac}=read(live);
  const config={default:{type:'primary_standby',viaIntfs:[primary],backup:{viaIntfs:[name]}}};
  const policies=require('./policy-routing').runtime(controller);
  let state={active:primary};
  for (;;) {
    const links=inventory(),link=links.find(l=>l.ifname===name);
    if (!link?.wired || link.master || link.address!==mac) throw Error('Backup NIC changed');
    const defaults=routing.routes().filter(r=>r.dst==='default');
    const path=dev=>defaults.find(r=>r.dev===dev && isIPv4(r.gateway) && !r.flags?.includes('linkdown'));
    const backup=path(name),upstream=path(primary);
    const source=links.find(l=>l.ifname===primary)?.addr_info.find(a=>a.family==='inet'&&a.scope==='global')?.local||null;
    const [a,b]=await Promise.all([upstream?probe(primary):false,backup?probe(name):false]);
    const next=core.select(config,state,a,b);
    // Link loss normally removes the primary default. A retained linkdown
    // route still needs the policy override while the backup is healthy.
    const retained=defaults.some(r=>r.dev===primary);
    route(next.active===name && retained?{name,gateway:backup.gateway,source}:null);
    // Without a primary default Linux selects the remaining networkd route immediately.
    const active=!retained && backup?name:next.active;
    if (active!==state.active) console.log('WAN selected',active);
    const routingPolicy=policies.sync(b?{name,gateway:backup.gateway}:null,()=>[main(),...tagged(true)]);
    state={...next,name,active,routingPolicy,primaryGateway:upstream?.gateway,gateway:backup?.gateway,checkedAt:Date.now()};
    save(health,state,0o644);
    await new Promise(resolve=>setTimeout(resolve,10000));
  }
}
module.exports={handle,firewall,vlan,overlay,controller};
if (require.main===module) {
  const [action,mode]=process.argv.slice(2);
  if (action==='selftest') selftest();
  else if (action==='watch') watch().catch(err=>{console.error(err);process.exitCode=1;});
  else if (['up','down'].includes(action)) {
    if (mode==='locked') lifecycle(action==='up');
    else require('./segments').locked(__filename,[action]);
  } else throw Error('Unknown standby action');
}


// No writes to the host journal or network during installer validation.
function selftest() {
  if (fs.readlinkSync('/proc/self/ns/net')===fs.readlinkSync('/proc/1/ns/net'))
    throw Error('Isolated network namespace required');
  for (const [dev,n] of [['primary',1],['backup',2]]) {
    run('/usr/sbin/ip','link','add',dev,'type','dummy');
    run('/usr/sbin/ip','link','set',dev,'up');
    ip('address','add','10.0.'+n+'.2/24','dev',dev);
    ip('route','add','default','via','10.0.'+n+'.1','dev',dev,'metric',String(n*100));
  }
  const lans=[{wan:'primary',lan:'inside',network:'10.10.0.0/24'}];
  const ipt=(...args)=>run('/usr/sbin/iptables',...args);
  for (const chain of ['FIREWALLA_IN','FIREWALLA_FWD','FIREWALLA_POLICY']) ipt('-N',chain);
  for (let i=0;i<3;i++) ipt('-A','FIREWALLA_FWD','-j','DROP');
  firewall(lans,'backup',true,routing,lans[0].network);
  const extra=core.extra(lans,'backup');
  for (const args of [...extra.filter,...core.host(lans[0].network,'backup')]) ipt('-C',...args);
  ipt('-t','nat','-C','POSTROUTING',...extra.nat[0]);
  free();
  const rows=overlay({name:'backup',gateway:'10.0.2.1',source:'10.0.1.2'});
  for (const [kind,...args] of rows) ip(kind,'add',...args);
  const dev=(...args)=>JSON.parse(ip('-j','route','get',...args))[0].dev;
  if (dev('192.0.2.1')!=='backup'||dev('192.0.2.1','from','10.0.1.2')!=='primary'||
      dev('10.0.1.1')!=='primary') throw Error('Standby route check failed');
  for (const [kind,...args] of rows.reverse()) ip(kind,'del',...args);
  free();
  if (dev('192.0.2.1')!=='primary') throw Error('Failback check failed');
  require('./policy-routing').selftest(lans,ip,dev);
  firewall(lans,'backup',false,routing,lans[0].network);
}
