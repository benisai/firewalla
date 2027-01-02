'use strict';

const fs=require('node:fs');
const geo=require('./geo');
const apps=require('./apps');
const {execFileSync}=require('node:child_process');
const {isIPv4,isIPv6}=require('node:net');
const {Address4,Address6}=require('ip-address');
const ipv6=require('../firerouter/core/ipv6');
const {isLocalDomainSuffixValid,isReservedLocalHostname}=require('../util/domainRules');
const {resolve4WithTimeout,resolve6WithTimeout}=require('../net2/DomainLookup');
const Policy=require('../alarm/PolicyCore');
const {Rule}=require('../net2/Iptables');
const empty={revision:0,items:[]};
const exact=(o,keys)=>o && Object.getPrototypeOf(o)===Object.prototype &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));

// Firewalla Policy.direction calls the combined mode "bidirection".
// Pre-12B custom rules have no direction and must remain outbound.
const direction=r=>r.direction===undefined?'outbound':r.direction;
const directions=['outbound','inbound','bidirection'];
const scheduler=require('../alarm/ScheduleCore');
const isNetwork=id=>typeof id==='string'&&/^intf:(0|[1-9]\d{0,3})$/.test(id)&&Number(id.slice(5))<=4094;

// Scope IDs come from the dashboard. Only FireRouter supplies kernel names.
function networks(config) {
  const read=name=>JSON.parse(fs.readFileSync(config+name+'.json'));
  if (!fs.existsSync(config+'network.json')) return {};
  const main=require('../firerouter/core/ubuntu').render(read('network'));
  const out={'intf:0':{label:'Main LAN',lan:main.lan,network:main.network}};
  if (fs.existsSync(config+'vlans.json')) {
    const state=read('vlans');
    if (state.parent!==main.lan) return out;
    for (const v of state.items) if (v.enabled&&v.ipv4) {
      const {lan,network}=require('../firerouter/core/vlan_lan').plan(v,main.wan);
      out[Policy.INTF_PREFIX+v.vid]={label:'VLAN '+v.vid+' · '+v.name,lan,network};
    }
  }
  return out;
}

// Freeze the minute and interface bindings once per transaction. Readers and
// rollback use the applied snapshot, even if a window changed in the meantime.
function context(state,nets,now) {
  const inactive={};
  for (const {uid,...r} of state.items) {
    validate(r);
    if (r.expiresAt!==undefined && now>=r.expiresAt) inactive[uid]='Expired';
    else if (isNetwork(r.scope)&&!nets[r.scope]) inactive[uid]='Network unavailable';
    else if (r.schedule && scheduler.reason(r.schedule,now)) inactive[uid]='Outside schedule';
  }
  return {networks:nets,inactive};
}
function effective(state,ctx) {
  if (!ctx) return state;
  return {...state,networks:ctx.networks,items:state.items.filter(r=>!ctx.inactive[r.uid]).concat(ctx.timeRules||[])};
}

function validate(v) {
  const keys=['scope','action','type','target','protocol','port','disabled'];
  if (Object.hasOwn(v,'schedule')) {
    keys.push('schedule');
    scheduler.validate(v.schedule);
    if (v.schedule.windows.some(w=>w.mode!=='access')) throw Error('Expected active rule windows');
  }
  if (Object.hasOwn(v,'expiresAt')) {
    keys.push('expiresAt');
    if (!Number.isSafeInteger(v.expiresAt)||v.expiresAt<=0||v.expiresAt>253402300799999)
      throw Error('Invalid rule expiration');
  }
  if (typeof v.scope==='string'&&v.scope.startsWith(Policy.INTF_PREFIX)&&!isNetwork(v.scope))
    throw Error('Invalid network scope');
  if (geo.managed(v)&&Object.hasOwn(v,'direction')) keys.push('direction');
  if (!exact(v,keys) || !directions.includes(direction(v)) ||
      typeof v.scope!=='string'||!['block','allow'].includes(v.action)||typeof v.disabled!=='boolean'||
      typeof v.target!=='string'||!['any','tcp','udp'].includes(v.protocol)||typeof v.port!=='string')
    throw Error('Invalid custom rule');
  if (v.port) {
    if (!/^[1-9]\d{0,4}(-[1-9]\d{0,4})?$/.test(v.port)) throw Error('Invalid port');
    const [lo,hi=lo]=v.port.split('-').map(Number);
    if (lo>hi || hi>65535) throw Error('Invalid port range');
  }
  const t=v.target;
  if (geo.managed(v)) {
    geo.setName(v);
    if (v.action!=='block' || v.port || v.protocol!=='any') throw Error('Expected a geographic block');
  } else if (apps.managed(v)) {
    if (!apps.selected(v).length || v.action!=='block' || v.port || v.protocol!=='any')
      throw Error('Expected a catalog block');
  } else if (v.type==='port') {
    if (!v.port || t!=='') throw Error('Expected port');
  } else if (v.type==='ip') {
    if (!ipv6.destination(t) && !isIPv4(t) && !(/^[0-9.]+\/(?:[0-9]|[12]\d|3[0-2])$/.test(t) && isIPv4(t.split('/')[0]) &&
        new Address4(t).startAddress().correctForm()===t.split('/')[0])) throw Error('Invalid IPv4 or IPv6 address or subnet');
  } else if (v.type!=='domain' || !isLocalDomainSuffixValid(t) || isReservedLocalHostname(t) ||
      !/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(t) || /(^|\.)-|-(\.|$)|\.(local|lan|arpa|localhost)$/.test(t))
    throw Error('Expected a hostname');
}
function change(state,edit,groups,known,validMac,nets={}) {
  // Replace one geographic list through the same validator and policy transaction
  // as Rules. Keep existing IDs and never touch a different scope or rule type.
  const listKeys=['revision','scope','geography','targets'];
  if (exact(edit,listKeys)||exact(edit,[...listKeys,'direction'])) {
    if (!directions.includes(direction(edit))) throw Error('Invalid direction');
    const {revision,scope,geography:type,targets}=edit;
    if (revision!==state.revision || !geo.managed({type}) || typeof scope!=='string' ||
        !Array.isArray(targets) || targets.length>128 || new Set(targets).size!==targets.length)
      throw Error('Invalid geographic list');
    const remaining=new Set(targets);
    let next=state;
    const write=(uid,value)=>{
      next=change(next,{revision:next.revision,uid,value},groups,known,validMac,nets);
    };
    for (const {uid,...rule} of state.items) {
      if (rule.scope!==scope || rule.type!==type || direction(rule)!==direction(edit)) continue;
      remaining.delete(rule.target);
      if (!targets.includes(rule.target)) write(uid,null);
      else if (rule.disabled) write(uid,{...rule,disabled:false});
    }
    for (const target of remaining)
      write(null,{scope,type,target,...(edit.direction?{direction:edit.direction}:{}),action:'block',disabled:false,port:'',protocol:'any'});
    return next;
  }
  if (exact(edit,['revision','uids','operation'])) {
    const {revision,uids,operation}=edit;
    if (state.revision!==revision || !['enable','disable','delete'].includes(operation) ||
        !Array.isArray(uids) || !uids.length || uids.length>128 || new Set(uids).size!==uids.length)
      throw Error('Invalid bulk edit');
    // Use the same validation and scope checks as a single edit, then publish once.
    let next=state;
    for (const uid of uids) {
      const item=next.items.find(r=>r.uid===uid);
      if (!item) throw Error('Unknown rule');
      const {uid:_,...v}=item;
      const value=operation==='delete'?null:{...v,disabled:operation==='disable'};
      next=change(next,{revision:next.revision,uid,value},groups,known,validMac,nets);
    }
    return {revision:revision+1,items:next.items};
  }
  if (!exact(edit,['revision','uid','value']) || state.revision!==edit.revision) throw Error('Refresh rules');
  const {uid,value}=edit;
  const old=state.items.find(r=>r.uid===uid);
  if (!old && (uid!==null || value===null)) throw Error('Unknown rule');
  const items=state.items.filter(r=>r!==old);
  const revision=state.revision+1;
  if (value!==null) {
    validate(value);
    if (isNetwork(value.scope)) {
      if (!Object.hasOwn(nets,value.scope) && !(old?.scope===value.scope&&value.disabled))
        throw Error('Unknown routed network');
    } else if (value.scope.startsWith(Policy.TAG_PREFIX)) {
      if (!groups.items.some(g=>Policy.TAG_PREFIX+g.uid===value.scope)) throw Error('Unknown group');
    } else if (value.scope!=='firewall' && (!validMac(value.scope)||value.scope!==value.scope.toUpperCase()||
      (known && !known.has(value.scope) && old?.scope!==value.scope))) throw Error('Unknown device');
    if (items.length>=128) throw Error('Rule limit reached');
    items.push({...value,uid:uid??String(revision)});
    items.sort((a,b)=>Number(a.uid)-Number(b.uid));
  }
  return {revision,items};
}

// Resolve in parallel through the router's unfiltered upstream path, including
// its configured DoH provider. Never fall back to an external bootstrap DNS.
async function resolve(names,gateway,dual) {
  if (!isIPv4(gateway)) throw Error('Expected router IPv4 address');
  const resolver=new (require('node:dns').promises.Resolver)({timeout:1500,tries:1});
  resolver.setServers([gateway+':1053']);
  const entries=await Promise.all(names.map(async name=>{
    const [ips,ips6]=await Promise.all([
      resolve4WithTimeout(d=>resolver.resolve4(d+'.'),name,3000),
      dual && resolve6WithTimeout(d=>resolver.resolve6(d+'.'),name,3000)
    ]);
    return [name,dual?{ips,ips6}:ips];
  }));
  resolver.cancel();
  return Object.fromEntries(entries);
}
function lookup(names,dual=false) {
  const input=JSON.stringify({names,dual});
  return JSON.parse(execFileSync(process.execPath,['--no-addons',__filename],{input,timeout:5000,encoding:'utf8'}));
}
if (require.main===module) {
  const gateway=JSON.parse(fs.readFileSync('/run/firewalla-dns-policy/owner.json','utf8')).gateway;
  const {names,dual}=JSON.parse(fs.readFileSync(0,'utf8'));
  resolve(names,gateway,dual).then(result=>process.stdout.write(JSON.stringify(result)));
}

function refresh(state,cache,query,now,groups={items:[]},rows=[],dual=true) {
  const names=[...new Set(state.items.filter(r=>!r.disabled&&r.type==='domain').map(r=>r.target))];
  if (names.length>32) throw Error('Too many hostnames');
  const enabled=state.items.filter(r=>apps.managed(r)&&!r.disabled);
  const seeds=new Set(enabled.flatMap(r=>apps.hosts(r,{})));
  const seen=apps.discover(enabled,groups,cache,rows,now,state.networks);
  for (const name of seeds) delete seen[name];
  const learned=[...new Set(enabled.flatMap(r=>apps.hosts(r,seen)))].filter(n=>seen[n])
    .sort((a,b)=>seen[b].seen-seen[a].seen).slice(0,32);
  for (const name of [...seeds,...learned]) if (!names.includes(name)) names.push(name);
  let answers={};
  if (query && names.length) {
    try { answers=query(names,dual); } catch { console.error('Custom DNS lookup unavailable'); }
  }
  const next={};
  for (const name of names) {
    const answer=answers[name];
    const ips=[...new Set(Array.isArray(answer)?answer:answer?.ips||[])].filter(isIPv4).sort();
    const previous=cache[name]||{ips:[],at:null};
    next[name]=ips.length && ips.length<=16 ? {ips,at:now,stale:false} :
      query?{...previous,stale:true}:{...previous};
    if (dual && query) {
      const list=Array.isArray(answer)?answer.filter(isIPv6):answer?.ips6;
      const ok=Array.isArray(list)&&list.length<=16&&list.every(ip=>isIPv6(ip)&&ipv6.destination(ip));
      // Never let a fresh A response erase the last working AAAA block.
      next[name].ips6=ok&&list.length?[...new Set(list.map(ip=>new Address6(ip).correctForm()))].sort():previous.ips6||[];
      next[name].stale6=!ok||(!list.length&&next[name].ips6.length>0);
    }
    if (seen[name]) next[name].seen=seen[name].seen;
    else delete next[name].seen;
  }
  return next;
}

function orderedRules(state,groups,validMac) {
  const ordered=[];
  let cost=0,appCost=0;
  for (const {uid,...v} of state.items) {
    validate(v);
    const group=v.scope.startsWith(Policy.TAG_PREFIX);
    const network=isNetwork(v.scope),global=v.scope==='firewall';
    const lan=network?state.networks?.[v.scope]?.lan:undefined;
    if (network&&lan&&!/^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(lan)) throw Error('Invalid LAN interface');
    const members=global||network?[null]:group?groups.items.find(g=>Policy.TAG_PREFIX+g.uid===v.scope)?.members||[]:[v.scope];
    if (!global && !network && !members.every(validMac)) throw Error('Invalid rule MAC');
    const rule=Object.assign(new Policy(),{uid,...v,scope:global||group||network?undefined:members,
      tag:group||network?[v.scope]:undefined,members,lan});
    if (rule.isDisabled()) continue;
    if (apps.managed(v)) {
      rule.action='app_block';
      appCost+=members.length*(apps.hosts(v,{}).length+apps.extraLimit)*16;
      if (appCost>65536) throw Error('Too many expanded application matches');
    } else cost+=members.length*(v.type==='domain'?16:1)*(v.protocol==='any'&&v.port?2:1);
    if (cost>16384) throw Error('Too many expanded rules');
    if (!network||lan) ordered.push(rule);
  }
  return ordered.sort((a,b)=>a.priorityCompare(b));
}

function destinations(r,cache,six=false) {
  if (apps.managed(r)) return apps.targets(r,cache,six);
  if (r.type==='ip' && r.target.includes(':')!==six) return [];
  if (r.type!=='domain') return [r.target];
  const record=cache[r.target];
  if (!record || ((six?record.stale6:record.stale)&&!r.isBlockAction())) return [];
  return (six?record.ips6:record.ips)||[];
}

function expand(state,groups,cache,validMac,tag=false,geoVersion,six=false) {
  const lines=[];
  const ids=tag && new Map(state.items.map(r=>[r.uid,require('./rule-stats').identity(r)]));
  for (const r of orderedRules(state,groups,validMac)) {
    if (direction(r)==='inbound') continue;
    const targets=destinations(r,cache,six);
    const protocols=r.protocol!=='any'?[r.protocol]:r.port?['tcp','udp']:[null];
    for (const mac of r.members) for (const target of targets) for (const proto of protocols) {
      const rule=new Rule().fam(six?6:4).chn(six?'FW6_POLICY':'FIREWALLA_POLICY');
      if (r.lan) rule.iif(r.lan);
      if (mac!==null) rule.mdl('mac','--mac-source '+mac);
      if (r.type==='domain' && !(six?isIPv6(target)&&ipv6.destination(target):isIPv4(target))) throw Error('Invalid mapping');
      if (geo.managed(r)) rule.set(geo.setName(r,geoVersion,six),'dst');
      else if (target) rule.dst(target);
      if (proto) rule.pro(proto);
      if (r.port) rule.dport(r.port.replace('-',':'));
      if (tag) rule.mdl('comment','--comment ow_'+ids.get(r.uid));
      lines.push('-A '+rule.jmp(r.isBlockAction()?'DROP':'RETURN').essential());
    }
  }
  return lines;
}
module.exports={context,effective,isNetwork,networks,direction,empty,change,orderedRules,destinations,expand,refresh,lookup,apps,geo};
