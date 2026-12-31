'use strict';

const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {isIPv4}=require('node:net');
const {Address4}=require('ip-address');
const {render,subnet}=require('../firerouter/core/ubuntu');
const {hostLine,leaseHeldByOtherMac}=require('../extension/dnsmasq/reservation');
const routeArgs=require('../firerouter/util/route_args');
const routing=require('./routed-lan');
const {validate}=require('./quarantine');
const dir='/run/firewalla-network/',file='/etc/firewalla/addressing.json';
const empty={revision:0,reservations:[],routes:[]};
const read=(path,def)=>fs.existsSync(path)?JSON.parse(fs.readFileSync(path,'utf8')):def;
const text=path=>fs.existsSync(path)?fs.readFileSync(path,'utf8'):'';
const exec=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',timeout:5000});
const exact=(v,keys)=>v && Object.getPrototypeOf(v)===Object.prototype &&
  Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
function save(path,body,mode=0o600) {
  fs.writeFileSync(path+'.new',body,{mode,flush:true});
  fs.renameSync(path+'.new',path);
}
const hosts=p=>dir+'reservations-'+(p.vid||0);
const conf=p=>p.vid?p.root+'.conf':dir+'dnsmasq.conf';
const directive=p=>'dhcp-hostsfile='+hosts(p);
const attached=p=>text(conf(p)).split('\n').includes(directive(p));
const leaseFile=p=>p.vid?p.root+'.leases':dir+'leases';
const journal=p=>dir+'static-'+p.lan+'.json';
function usable(p,ip) {
  return isIPv4(ip) && ip!==p.gateway && subnet(p.gateway+'/'+p.network.split('/')[1]).usable(ip);
}
function validateReservation(r,p) {
  if (!exact(r,['lan','mac','ip']) || !p || p.wanOnly || r.lan!==p.lan || !usable(p,r.ip))
    throw Error('Choose a usable LAN address');
  validate([r.mac]);
}
function hostText(state,p) {
  const lines=[];
  for (const r of state.reservations.filter(r=>r.lan===p.lan)) {
    validateReservation(r,p);
    lines.push(hostLine(r.mac,p.lan,r.ip)+'\n');
  }
  return lines.join('');
}
function prepare(p) {
  save(hosts(p),hostText(read(file,empty),p),0o644);
  const v6=read(dir+'ipv6-boot.json',null);
  const dynamic=v6?.dns&&(!p.vid||v6.vlans.some(v=>v.vid===p.vid));
  const conf=(dynamic?p.dnsmasq.replace('bind-interfaces','bind-dynamic'):p.dnsmasq)+directive(p)+'\n';
  return require('./local-dns').prepare(p,conf);
}
function occupied(r,leases,neighbors,now=Date.now()/1000) {
  const held=leases.split('\n').map(s=>s.trim().split(/\s+/)).filter(([expiry,,ip])=>
    ip===r.ip && (+expiry===0 || +expiry>now));
  return leaseHeldByOtherMac(r.mac,[r.ip],{[r.ip]:held}) ||
    neighbors.some(n=>n.dst===r.ip && n.lladdr && n.lladdr.toUpperCase()!==r.mac &&
      n.state?.some(s=>['PERMANENT','REACHABLE','PROBE','DELAY'].includes(s)));
}
function reload(p,body) {
  save(hosts(p),body,0o644);
  if (p.online && attached(p)) exec('/usr/bin/systemctl',['kill','--kill-whom=main','--signal=HUP',
    p.vid?'firewalla-vlan@'+p.vid+'.service':'firewalla-network.service']);
}
function destination(value) {
  if (typeof value!=='string') throw Error('Invalid destination');
  const [ip,prefix,...rest]=value.split('/');
  if (!isIPv4(ip)||rest.length||!/^([89]|[12]\d|3[0-2])$/.test(prefix)||
      /^(0|127)\.|^169\.254\./.test(ip)||Number(ip.split('.')[0])>=224)
    throw Error('Use a unicast IPv4 network /8 through /32');
  const addr=new Address4(value);
  if (addr.startAddress().correctForm()!==ip) throw Error('Use the network address');
  return addr;
}
function conflict(a,b) {
  return a.isInSubnet(b)||b.isInSubnet(a);
}
function validateRoute(r,p,networks,existing,client) {
  if (!exact(r,['lan','dst','via']) || !p || r.lan!==p.lan || !usable(p,r.via))
    throw Error('Next hop must be on the selected link');
  const dest=destination(r.dst);
  const protectedRanges=[...networks,client,...existing.map(a=>a.dst)].filter(s=>s && s!=='default' && s!=='0.0.0.0/0');
  if (protectedRanges.some(s=>conflict(dest,new Address4(s)))) throw Error('Overlapping or protected destination');
}
function change(state,input,links,existing=[],client=null) {
  if (!exact(input,['revision','kind','index','item']) || input.revision!==state.revision ||
      !['routes','reservations'].includes(input.kind)) throw Error('Refresh addressing');
  const {kind,index,item}=input;
  const list=state[kind].slice();
  if (index!==null) {
    if (!Number.isInteger(index)||!list[index]||item!==null) throw Error('Invalid removal');
    list.splice(index,1);
  } else {
    const p=links.find(l=>l.lan===item?.lan);
    if (kind==='reservations') {
      validateReservation(item,p);
      if (list.length>=512 || list.some(r=>r.lan===item.lan && (r.mac===item.mac || r.ip===item.ip)))
        throw Error('Duplicate reservation or limit reached');
    } else {
      if (list.length>=64 || !p?.online) throw Error('Offline interface or limit reached');
      validateRoute(item,p,links.map(l=>l.network),[...existing,...list],client);
    }
    list.push(item);
  }
  return {...state,revision:state.revision+1,[kind]:list};
}
function args(r,add) {
  const argv=routeArgs(r.dst,r.via,r.lan,'main',50).slice(1);
  if (!add) argv[2]='del';
  return [...argv,'proto','197'];
}
// A downstream router on a LAN may serve clients on that same LAN.
// No WAN ingress or inter-LAN permission is granted by a static route.
function filterRows(r,p) {
  if (p.wanOnly) return [];
  const pair=['FIREWALLA_FWD','-i',p.lan,'-o',p.lan];
  const out=[...pair,'-s',p.network,'-d',r.dst,'-m','conntrack','--ctstate','NEW,ESTABLISHED','--ctdir','ORIGINAL'];
  return [[...out,'-j','FIREWALLA_POLICY'],[...out,'-j','ACCEPT'],
    [...pair,'-s',r.dst,'-d',p.network,'-m','conntrack','--ctstate','ESTABLISHED','--ctdir','REPLY','-j','ACCEPT']];
}
function matches(r,row) {
  return (row.dst===r.dst || row.dst+'/32'===r.dst) && row.dev===r.lan &&
    row.gateway===r.via && Number(row.protocol)===197 && row.metric===50;
}
const kernel={
  route:(r,add)=>exec('/usr/sbin/ip',args(r,add)),
  filter:(rows,add)=>routing.filter({filter:rows},add)
};
function applyRoute(r,p,add,persist,ops=kernel,present=true) {
  const rows=filterRows(r,p);
  const undo=[];
  function route() {
    if (!add && !present) return;
    ops.route(r,add);
    undo.push(()=>ops.route(r,!add));
  }
  function filter() {
    if (!rows.length) return;
    ops.filter(rows,add);
    undo.push(()=>ops.filter(rows,!add));
  }
  try {
    if (add) { route(); filter(); }
    else { filter(); route(); }
    persist();
  } catch(err) {
    for (const fn of undo.reverse()) try { fn(); } catch(e) { console.error('Static rollback:',e.message); }
    throw err;
  }
}
function updateRoute(r,p,add,persist=()=>{}) {
  const path=journal(p),prior=read(path,[]);
  const owned=prior.some(v=>v.dst===r.dst);
  if (owned===add) return persist();
  const next=add?[...prior,r]:prior.filter(v=>v.dst!==r.dst);
  applyRoute(r,p,add,()=>{
    save(path,JSON.stringify(next));
    try { persist(); } catch(err) { save(path,JSON.stringify(prior)); throw err; }
  },kernel,add || routing.routes().some(row=>matches(r,row)));
}
function links() {
  const plan=render(read('/etc/firewalla/network.json'));
  const list=[{lan:plan.lan,gateway:plan.gateway,network:plan.network,label:'Main LAN',online:true}];
  for (const v of read('/etc/firewalla/vlans.json',{items:[]}).items.filter(routing.routed)) {
    const {lan,gateway,network,vid,root}=require('../firerouter/core/vlan_lan').plan(v,plan.wan);
    list.push({lan,gateway,network,vid,root,label:v.name+' · VLAN '+vid,online:fs.existsSync(root+'.ready')});
  }
  const backup=read('/etc/firewalla/standby.json',null);
  const addresses=require('node:os').networkInterfaces();
  for (const name of [plan.wan,backup?.name].filter(Boolean)) {
    const local=addresses[name]?.find(a=>a.family==='IPv4'&&!a.internal);
    list.push({lan:name,wanOnly:true,label:name===plan.wan?'Primary WAN':'Backup WAN',online:!!local,
      gateway:local?.address,network:local?.cidr});
  }
  return list;
}
const client=()=>require('./hardening').management(read('/etc/firewalla/hardening.json').connection).client;
function lifecycle(open,vlan=null) {
  if (!fs.existsSync(file)) return;
  const all=links();
  for (const p of all.filter(l=>vlan?l.lan===vlan:!l.vid)) {
    const rows=(open?read(file,empty).routes:read(journal(p),[])).filter(r=>r.lan===p.lan);
    for (const r of rows) {
      if (open) {
        try {
          validateRoute(r,p,all.map(l=>l.network),routing.routes(),client());
          updateRoute(r,p,true);
        } catch(err) { console.error('Static route inactive:',r.dst,err.message); }
      } else updateRoute(r,p,false);
    }
  }
}
function referenced(name) {
  const state=read(file,empty);
  return [...state.reservations,...state.routes].some(r=>r.lan===name);
}
function audit() {
  const state=read(file,empty),rows=[];
  if (!state.routes.length && !state.reservations.length) return rows;
  const all=links(),existing=routing.routes();
  for (const r of state.routes) {
    const p=all.find(l=>l.lan===r.lan);
    if (!p || !existing.some(row=>matches(r,row))) throw Error('Static route unavailable: '+r.dst);
    rows.push(...filterRows(r,p));
  }
  for (const lan of new Set(state.reservations.map(r=>r.lan))) {
    const p=all.find(l=>l.lan===lan);
    if (!p || !attached(p) || text(hosts(p))!==hostText(state,p))
      throw Error('DHCP reservations pending on '+lan);
  }
  return rows;
}
function commitReservation(state,next,p,persist,notify=reload) {
  const before=hostText(state,p),after=hostText(next,p);
  try { notify(p,after); persist(); }
  catch(err) { notify(p,before); throw err; }
}
function handle(input,locked=false) {
  // Share the VLAN lifecycle lock so an interface cannot be torn down
  // between validating a next hop and applying the associated firewall rows.
  if (!locked && input!=='list')
    return JSON.parse(require('./segments').locked(__filename,['edit'],JSON.stringify(input)));
  require('./lan-web').profile();
  const state=read(file,empty),all=links(),existing=routing.routes();
  if (input==='list') return {...state,links:all.map(p=>({lan:p.lan,label:p.label,network:p.network,
    wanOnly:!!p.wanOnly,online:p.online,ready:!p.wanOnly && p.online && attached(p)})),
    routes:state.routes.map(r=>({...r,active:existing.some(row=>matches(r,row))}))};
  if (fs.existsSync('/etc/firewalla/safeguard-checkpoint')) throw Error('Network trial pending');
  let next;
  try { next=change(state,input,all,existing,client()); }
  catch(err) { return {error:err.message}; }
  const r=input.item||state[input.kind][input.index];
  if (input.kind==='reservations' && require('./nat').referenced(r.lan,r.ip))
    return {error:'Remove the associated port forward first'};
  const p=all.find(l=>l.lan===r.lan);
  const persist=()=>save(file,JSON.stringify(next));
  if (!p) persist();
  else if (input.kind==='routes') {
    if (input.item) routing.guards();
    updateRoute(r,p,!!input.item,persist);
  } else {
    if (input.item && !p.online) return {error:'LAN offline'};
    if (input.item && occupied(r,text(leaseFile(p)),JSON.parse(exec('/usr/sbin/ip',['-j','-4','neigh','show','dev',p.lan]))))
      return {error:'Address already in use'};
    commitReservation(state,next,p,persist);
  }
  return handle('list');
}
module.exports={links,usable,attached,destination,save,exact,audit,commitReservation,empty,prepare,hostText,occupied,change,args,filterRows,matches,applyRoute,lifecycle,referenced,handle};

if (require.main===module) {
  if (process.argv[2]!=='edit' || process.argv[3]!=='locked' || process.getuid()!==0)
    throw Error('Expected the privileged addressing helper');
  fs.writeFileSync(1,JSON.stringify(handle(JSON.parse(fs.readFileSync(0,'utf8')),true)));
}
