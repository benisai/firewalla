'use strict';

const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {plan,validate}=require('../firerouter/core/vlan_lan');
const dir='/run/firewalla-network/';
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const run=(cmd,args,input)=>execFileSync(cmd,args,{input,encoding:'utf8',timeout:8000});
const ip=(...args)=>run('/usr/sbin/ip',args);
const routes=()=>JSON.parse(ip('-j','-4','route','show','table','main'));
const routed=v=>v?.enabled && v.ipv4;
const unit=id=>'firewalla-vlan@'+id+'.service';
const root=id=>dir+'vlan-'+id;
const system=(...args)=>execFileSync('/usr/bin/systemctl',args,{timeout:15000});
function start(v,boot=false) {
  const file=root(v.vid)+'.json';
  fs.writeFileSync(file+'.new',JSON.stringify(v),{mode:0o600});
  fs.renameSync(file+'.new',file);
  system(...(boot?['--no-block']:[]),'start',unit(v.vid));
  if (!boot) {
    system('is-active','--quiet',unit(v.vid));
    if (!fs.existsSync(root(v.vid)+'.ready')) throw Error('LAN startup incomplete');
  }
}
function stop(v) {
  system('stop',unit(v.vid));
  if (fs.existsSync(root(v.vid)+'.active')) throw Error('LAN teardown incomplete');
  fs.rmSync(root(v.vid)+'.json',{force:true});
}

// One edit per revision. Stop the old service before changing its link.
// Restore it only after the link manager has finished its own rollback.
function transition(before,after,original,item,apply,persist,ops={start,stop}) {
  const old=before.items.find(v=>v.vid===original);
  let stopped=false,started=false;
  try {
    if (routed(old)) { ops.stop(old); stopped=true; }
    return apply(before,after,next=>{
      try {
        if (routed(item)) { started=true; ops.start(item); }
        persist(next);
      } catch(err) {
        if (started) ops.stop(item);
        throw err;
      }
    });
  } catch(err) {
    if (stopped) ops.start(old);
    throw err;
  }
}

function transaction(p,open,position=3) {
  const rows=open?[...p.filter].reverse():p.filter;
  return ['*filter',...rows.map(([chain,...args])=>[
    ...(open?['-I',chain,chain==='FIREWALLA_IN'?1:position]:['-D',chain]),...args
  ].join(' ')),'COMMIT',''].join('\n');
}
function filter(p,open) {
  const args=['--wait','5','--noflush'];
  const input=transaction(p,open,fs.existsSync('/run/firewalla-network/nat.json')?4:3);
  run('/usr/sbin/iptables-restore',[...args,'--test'],input);
  run('/usr/sbin/iptables-restore',args,input);
}
const nat=(p,op)=>run('/usr/sbin/iptables',['-w','5','-t','nat',op,'POSTROUTING',...p.nat]);
function owned(v,parent) {
  const link=require('./vlans').manager(parent).view({items:[v]}).items[0];
  if (link.status!=='enabled') throw Error('VLAN ownership or status changed');
  return link.index;
}
function guards(exec=run) {
  for (const [base,chain] of [['INPUT','FIREWALLA_IN'],['FORWARD','FIREWALLA_FWD']]) {
    const list=c=>exec('/usr/sbin/iptables',['-w','5','-S',c]).split('\n').filter(l=>l.startsWith('-A '+c+' '));
    if (list(base)[0]!=='-A '+base+' -j '+chain || list(chain).at(-1)!=='-A '+chain+' -j DROP')
      throw Error('Missing primary firewall guard '+chain);
  }
}
function prepare(p,v,parent) {
  guards();
  if (fs.existsSync(p.root+'.active')) throw Error('Prior LAN cleanup incomplete');
  const index=owned(v,parent);
  require('./vlan-vpn').beforeAddress(p);
  require('./guest').beforeAddress(p,p.wan);
  if (JSON.parse(ip('-j','-4','address','show','dev',p.lan)).some(i=>i.addr_info?.length))
    throw Error('VLAN already numbered');
  fs.writeFileSync(p.root+'.conf',require('./addressing').prepare(p),{mode:0o600});
  run('/usr/sbin/dnsmasq',['--test','--conf-file='+p.root+'.conf']);
  fs.writeFileSync(p.root+'.active',JSON.stringify({v,parent,index,wan:p.wan}),{mode:0o600,flag:'wx'});
  ip('link','set','dev',p.lan,'arp','on');
  ip('address','add',p.gateway+'/24','dev',p.lan);
}
function open(p) {
  const state=read(p.root+'.active');
  if (owned(state.v,state.parent)!==state.index) throw Error('VLAN replaced');
  guards();
  p.filter.push(...require('./segments').incident(p.vid));
  nat(p,'-A');
  try {
    filter(p,true);
    try {
      require('./standby').vlan(p,true);
      try { fs.writeFileSync(p.root+'.ready','1',{flag:'wx'}); }
      catch(err) { require('./standby').vlan(p,false); throw err; }
      try { require('./addressing').lifecycle(true,p.lan); }
      catch(err) { console.error('Static VLAN routes:',err.message); }
    }
    catch(err) { filter(p,false); throw err; }
  } catch(err) { nat(p,'-D'); throw err; }
}
function close(id) {
  const base=root(id);
  if (!fs.existsSync(base+'.active')) return;
  const {v,parent,index,wan}=read(base+'.active');
  const p=plan(v,wan);
  if (p.vid!==id) throw Error('Mismatched VLAN journal');
  if (fs.existsSync(base+'.ready')) {
    require('./addressing').lifecycle(false,p.lan);
    p.filter.push(...require('./segments').incident(id));
    require('./standby').vlan(p,false);
    try { filter(p,false); }
    catch(err) { require('./standby').vlan(p,true); throw err; }
    nat(p,'-D');
    fs.unlinkSync(base+'.ready');
  }
  const link=require('./vlans').manager(parent).view({items:[v]}).items[0];
  if (link.index===index) {
    const addresses=JSON.parse(ip('-j','-4','address','show','dev',p.lan))[0]?.addr_info||[];
    if (addresses.some(a=>a.local===p.gateway && a.prefixlen===24))
      ip('address','del',p.gateway+'/24','dev',p.lan);
    ip('link','set','dev',p.lan,'arp','off');
  }
  fs.unlinkSync(base+'.active');
}

function main(action,arg) {
  const id=Number(arg);
  if (!Number.isInteger(id) || id<1 || id>4094 || String(id)!==arg) throw Error('Invalid VLAN ID');
  if (action==='close') return close(id);
  const v=read(root(id)+'.json');
  if (v.vid!==id || !routed(v)) throw Error('Invalid service profile');
  const {lan}=require('./lan-web').profile();
  const {wan}=read(dir+'active.json');
  const state=require('./vlans').check({revision:0,parent:lan,items:[v]},lan);
  const [p]=validate(state,wan,routes());
  if (action==='prepare') return prepare(p,v,lan);
  if (action==='open') return open(p);
  throw Error('Unknown VLAN action');
}
module.exports={guards,routed,validate,routes,start,transition,transaction,filter,nat};
if (require.main===module) {
  const [action,id,mode]=process.argv.slice(2);
  if (mode!=='locked' && ['open','close'].includes(action)) require('./segments').locked(__filename,[action,id]);
  else main(action,id);
}
