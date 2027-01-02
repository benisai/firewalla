'use strict';
// Import data through existing controllers only. No backup-supplied paths,
// commands, runtime identities, revisions, keys or management listeners.
const fs=require('node:fs');
const config='/etc/firewalla/';
const fields={
  time:['lan','source','redirect'],mdns:['lan','other'],guest:['lan','minutes'],
  iptv:['lan','wan','source','groups','quick'],radius:['lan','nas','user','stations','group'],
  pppoe:['wan','mtu'],ports:['first','second','mode','gateway'],balance:['primary','backup'],publicip:[]
};
for (const id of ['vpn1','vpn2','vpn3']) fields[id]=['lan','resolver','strict','backup'];
const sections={vlans:'vlans',addressing:'addressing',nat:'nat',localDns:'local-dns',standby:'standby',
  ipv6:'ipv6',wanPolicies:'wan-policies',vpnRoutes:'vpn-routes'};
function capture(json) {
  const services={};
  for (const [id,keys] of Object.entries(fields)) {
    const s=json('service-'+id+'.json',{});
    if (s?.enabled) services[id]=Object.fromEntries(keys.map(k=>[k,k==='backup'?String(s[k]||0):s[k]]));
  }
  const out={services};
  for (const [key,file] of Object.entries(sections)) out[key]=json(file+'.json',null);
  if (out.standby) out.standby={name:out.standby.name};
  return out;
}
function check(x) {
  if (!x||!x.services||Object.getPrototypeOf(x.services)!==Object.prototype||
      !require('./addressing').exact(x,['services',...Object.keys(sections)])||JSON.stringify(x).length>1024*1024)
    throw Error('Invalid network attachment');
  for (const [id,s] of Object.entries(x.services)) {
    if (!Object.hasOwn(fields,id)||!require('./addressing').exact(s,fields[id])||
        Object.values(s).some(v=>!['number','string','boolean'].includes(typeof v))) throw Error('Invalid service attachment');
  }
  if (x.vlans) require('./vlans').check(x.vlans,x.vlans.parent);
  if (x.localDns) {
    const dns=require('./local-dns');
    let v=dns.empty;
    for (const item of x.localDns.records) v=dns.change(v,{revision:v.revision,index:null,item});
    dns.change(v,{revision:v.revision,index:'servers',item:x.localDns.servers});
  }
  if (x.wanPolicies) require('./policy-routing').check(x.wanPolicies);
  if (x.ipv6) require('../firerouter/core/ipv6').check(x.ipv6,(x.vlans?.items||[]).filter(v=>v.enabled&&v.ipv4).map(v=>v.vid));
  for (const [items,max] of [[x.addressing?.routes,64],[x.addressing?.reservations,512],[x.nat?.items,64]])
    if (items!==undefined&&(!Array.isArray(items)||items.length>max)) throw Error('Invalid network list');
  return x;
}
function plan(x,from,to,extra='') {
  check(x);
  if (from.gateway!==to.gateway||from.network!==to.network) throw Error('Configure the saved LAN gateway and subnet first');
  const names=new Map([[from.lan,to.lan],[from.wan,to.wan]]);
  const spare=[x.standby?.name,x.services.ports?.first,x.services.ports?.second].filter(Boolean);
  for (const pair of extra?extra.split(','):[]) {
    const [old,next,...rest]=pair.split('=');
    if (!spare.includes(old)||names.has(old)||rest.length||!next) throw Error('Map spare ports as old=new');
    names.set(old,next);
  }
  for (const p of spare) if (!names.has(p)) names.set(p,p);
  if (new Set(names.values()).size!==names.size||[...names.keys(),...names.values()].some(p=>!require('../firerouter/core/standby').nameOK(p)))
    throw Error('Invalid or conflicting interface mapping');
  function map(item) {
    const copy={...item};
    for (const key of ['lan','wan','other','first','second']) if (Object.hasOwn(copy,key))
      copy[key]=names.get(copy[key])||copy[key];
    return copy;
  }
  const ops=[],services=[];
  const add=(key,put,del)=>ops.push({key,put,del});
  const parent=to.lan;
  for (const item of x.vlans?.items||[]) add('vlans',{parent,original:null,item},{parent,original:item.vid,item:null});
  for (const [revoke,grant] of (x.vlans?.access||[]).entries()) add('vlans',{parent,grant},{parent,revoke});
  if (x.standby) {
    const backup=names.get(x.standby.name);
    add('standby',{previous:null,backup},{previous:backup,backup:null});
  }
  for (const kind of ['reservations','routes'])
    for (const [index,item] of (x.addressing?.[kind]||[]).entries())
      add('addressing',{kind,index:null,item:map(item)},{kind,index,item:null});
  for (const [index,item] of (x.localDns?.records||[]).entries())
    add('localDns',{index:null,item},{index,item:null});
  if (x.localDns?.servers.length) add('localDns',{index:'servers',item:x.localDns.servers},{index:'servers',item:[]});
  for (const [index,item] of (x.nat?.items||[]).entries())
    add('nat',{index:null,item:{...map(item),enabled:false}},{index,item:null});
  if (x.ipv6&&x.ipv6.mode!=='off') add('ipv6',{...x.ipv6,rules:[]},require('../firerouter/core/ipv6').empty);
  for (const [id,values] of Object.entries(x.services)) {
    const target=map(values);
    if (id==='time') target.redirect=false;
    services.push({key:id,put:{id,enabled:true,values:target},del:{id,enabled:false}});
  }
  services.sort((a,b)=>Number(!!+a.put.values.backup)-Number(!!+b.put.values.backup));
  if (x.wanPolicies?.rules.length) services.push({key:'wanPolicies',put:{rules:x.wanPolicies.rules},del:{rules:[]}});
  if (x.vpnRoutes) services.push({key:'vpnRoutes',put:x.vpnRoutes,del:{defaultVpn:true,strictVPN:false,rules:[]}});
  return {mapping:Object.fromEntries(names),ops,services,review:{ipv6Rules:x.ipv6?.rules||[],nat:x.nat?.items||[],
    timeRedirect:!!x.services.time?.redirect}};
}
const get=(file,def={})=>fs.existsSync(config+file+'.json')?JSON.parse(fs.readFileSync(config+file+'.json')):def;
function emptyTarget(key,s) {
  switch(key) {
    case 'standby':return !s.name;
    case 'ipv6':return (!s.mode||s.mode==='off')&&!s.rules?.length;
    case 'localDns':return !s.records?.length&&!s.servers?.length;
    case 'addressing':return !s.reservations?.length&&!s.routes?.length;
    case 'nat':case 'vlans':return !s.items?.length;
    case 'vpnRoutes':case 'wanPolicies':return !s.rules?.length&&!s.strictVPN&&s.defaultVpn!==false;
    default:return !s.enabled;
  }
}
const current=key=>get(sections[key]||'service-'+key);
function conflicts(steps) {
  return [...new Set(steps.map(s=>s.key))].filter(key=>!emptyTarget(key,current(key)));
}
function dispatch(key,body) {
  const revision=current(key).revision||0;
  const input=key==='standby'?body:{...body,revision};
  const controller=key==='wanPolicies'?'policy-routing':key==='vpnRoutes'?'vpn-routing':sections[key]||'services';
  const result=require('./'+controller).handle(input);
  if (!result||result.error) throw Error('Controller rejected '+key+': '+(result?.error||'unavailable'));
}
async function replay(steps,transaction,apply=dispatch) {
  return transaction(async undo=>{
    for (const {key,put,del} of steps) {
      apply(key,put);
      undo(()=>apply(key,del));
    }
  });
}
async function recover(action,next,extra,transaction) {
  const {render}=require('../firerouter/core/ubuntu');
  const p=plan(next.topology,render(next.network),render(get('network')),extra);
  const steps=action==='--restore-services'?p.services:p.ops;
  console.log(JSON.stringify({mapping:p.mapping,network:p.ops.map(x=>x.put),services:p.services.map(x=>x.put),
    manualReview:p.review,occupied:conflicts([...p.ops,...p.services])},null,2));
  if (action==='--network-preview') return;
  require('./lan-web').profile();
  const occupied=conflicts(steps);
  if (occupied.length) throw Error('Use a clean target. Occupied: '+occupied.join(', '));
  console.log('Only on an isolated replacement. Keep clients disconnected. NAT imports disabled. Review IPv6 rules separately.');
  const tty=fs.openSync('/dev/tty','r+'),answer=Buffer.alloc(64);
  try {
    fs.writeSync(tty,'Type '+action.slice(2).toUpperCase()+' to apply: ');
    if (answer.toString('utf8',0,fs.readSync(tty,answer)).trim()!==action.slice(2).toUpperCase()) throw Error('Cancelled');
  } finally {fs.closeSync(tty);}
  await replay(steps,transaction);
  console.log('Applied '+steps.length+' edits. Check pending IPv6 reboot, NAT, DNS and service health before attaching clients.');
}
module.exports={capture,check,plan,replay,recover,emptyTarget};
