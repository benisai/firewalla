'use strict';

// Soft IPv4 WAN preferences. Primary uses the normal 8D route (including
// automatic recovery). Only backup preferences need a separate route.
const fs=require('node:fs');
const {isIPv4}=require('node:net');
const {execFileSync}=require('node:child_process');
const {MASK_REG,_policyRuleArgs}=require('../firerouter/util/policy_rule');
const {nameOK}=require('../firerouter/core/standby');
const {assignMembers}=require('./qos');
const {validate}=require('./quarantine');
const dir='/run/firewalla-network/',config='/etc/firewalla/';
const file=config+'wan-policies.json',journal=dir+'pbr-route.json',owner=dir+'pbr-owner';
const empty={revision:0,rules:[]};
const read=(f,def)=>fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):def;
const exact=(v,keys)=>v && Object.getPrototypeOf(v)===Object.prototype &&
  Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
const vlan=s=>/^vlan:[1-9]\d{0,3}$/.test(s);
const group=s=>/^tag:[1-9]\d{0,15}$/.test(s);
const table=30802,mark='0x1fe',nftTable='ip firewalla_pbr';
const nft=(args,input)=>execFileSync('/usr/sbin/nft',args,{input,encoding:'utf8',timeout:5000});
function check(state) {
  if (!exact(state,['revision','rules']) || !Number.isSafeInteger(state.revision) || state.revision<0 ||
      !Array.isArray(state.rules)||state.rules.length>64) throw Error('Invalid routing profile');
  const used=new Set();
  for (const rule of state.rules) {
    if (!exact(rule,['scope','wan']) || typeof rule.scope!=='string' ||
        !['primary','backup'].includes(rule.wan) || used.has(rule.scope)) throw Error('Invalid WAN preference');
    if (!group(rule.scope) && !vlan(rule.scope)) validate([rule.scope]);
    used.add(rule.scope);
  }
  return state;
}
function change(state,input,groups,vlans,known) {
  check(input);
  if (input.revision!==state.revision) throw Error('Refresh WAN policies');
  validateTargets(state,input,groups,vlans,known);
  return check({...input,revision:state.revision+1});
}
function validateTargets(state,input,groups,vlans,known) {
  for (const {scope} of input.rules) {
    if (state.rules.some(r=>r.scope===scope)) continue;
    if (vlan(scope)?!vlans.some(v=>'vlan:'+v.vid===scope):
        group(scope)?!groups.items.some(g=>'tag:'+g.uid===scope):known && !known.has(scope))
      throw Error('Unknown routing target');
  }
}
function handle(input) {
  require('./lan-web').profile();
  const state=check(read(file,empty));
  const vlans=read(config+'vlans.json',{items:[]}).items.filter(v=>v.enabled && v.ipv4)
    .map(({vid,name})=>({vid,name}));
  const standby=read(config+'standby.json',null);
  const result={state,vlans,backup:standby?.name||null,health:read(dir+'wan-health.json',null)};
  if (input==='list') return result;
  if (fs.existsSync(config+'safeguard-checkpoint')) throw Error('Network trial pending');
  try {
    result.state=change(state,input,read(config+'device-groups.json',{items:[]}),vlans);
    if (!standby && input.rules.some(r=>!state.rules.some(s=>s.scope===r.scope && s.wan===r.wan)))
      throw Error('Configure standby first');
  } catch { return {error:'invalid'}; }
  fs.writeFileSync(file+'.new',JSON.stringify(result.state),{mode:0o600,flush:true});
  fs.renameSync(file+'.new',file);
  return result;
}
function referenced(scope,base=config) {
  return check(read(base+'wan-policies.json',empty)).rules.some(r=>r.scope===scope);
}

function layout({gateway,name}) {
  if (!isIPv4(gateway)||!nameOK(name)) throw Error('Invalid policy gateway');
  const rule=(lookup,priority)=>['rule',..._policyRuleArgs(null,null,lookup,priority,mark+'/'+MASK_REG)];
  return [['route','default','via',gateway,'dev',name,'table',String(table),'proto','196'],
    [...rule('main',table-1),'suppress_prefixlength','0'],rule(table,table)];
}
function render(state,groups,lans) {
  check(state);
  const lines=['create table '+nftTable,
    'add chain '+nftTable+' fw_classify',
    'add chain '+nftTable+' fw_route_in { type filter hook prerouting priority -90; policy accept; }'];
  const base='add rule '+nftTable+' ';
  for (const {lan,network} of lans) {
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(lan) || !isIPv4(network.split('/')[0]) ||
        !/^[0-9.]+\/([1-9]|[12]\d|30)$/.test(network)) throw Error('Invalid LAN');
    lines.push(base+'fw_route_in ct direction original iifname "'+lan+'" ip saddr '+network+' meta mark & '+MASK_REG+' == 0 jump fw_classify');
  }
  const action=wan=>wan==='backup'?'meta mark set meta mark | '+mark+' return':'return';
  for (const r of assignMembers(state.rules.filter(r=>!vlan(r.scope)),groups))
    lines.push(base+'fw_classify ether saddr { '+r.members.join(', ')+' } '+action(r.wan));
  for (const r of state.rules.filter(r=>vlan(r.scope))) {
    const p=lans.find(p=>'vlan:'+p.vid===r.scope);
    if (p) lines.push(base+'fw_classify iifname "'+p.lan+'" '+action(r.wan));
  }
  return lines.join('\n')+'\n';
}

// Each caller serializes its own table updates. Check the complete nft
// transaction before atomically replacing the owned table.
function classifier(name,marker,run=nft,families=['ip']) {
  let prior=null;
  function install(text) {
    const owned=fs.existsSync(marker);
    if (!owned && !text) return;
    // The VPN classifier can migrate between IPv4 and dual-stack tables.
    // Replace the old family and install the new one in the same nft batch.
    const matches=JSON.parse(run(['-j','list','tables'])).nftables.filter(r=>
      families.includes(r.table?.family) && r.table.name===name);
    const present=matches.length>0;
    if (matches.length>1 || (present && !owned)) throw Error('Policy table in use');
    const nftTable=present?matches[0].table.family+' '+name:null;
    if (owned && present && prior===text && text) return;
    const input=(present?'delete table '+nftTable+'\n':'')+(text||'');
    if (input) {
      run(['-c','-f','-'],input);
      if (text && !owned) fs.writeFileSync(marker,'1',{flag:'wx',mode:0o600});
      try {run(['-f','-'],input);}
      catch (err) {
        if (text && !owned) fs.rmSync(marker,{force:true});
        throw err;
      }
    }
    if (!text) fs.rmSync(marker,{force:true});
    prior=text;
  }
  return install;
}
function manager(routes,run=nft,marker=owner) {
  const install=classifier('firewalla_pbr',marker,run);
  function reset() {
    install(null);
    routes.reset();
  }
  function apply(state,groups,lans,backup) {
    if (!backup || !state.rules.some(r=>r.wan==='backup')) return reset();
    const text=render(state,groups,lans);
    routes.route(backup);
    try { install(text); } catch(err) { reset(); throw err; }
  }
  return {apply,reset};
}
function runtime(controller) {
  const m=manager(controller(undefined,journal,layout,table));
  return {reset:m.reset,sync(backup,lans) {
    try {
      const state=check(read(file,empty));
      if (!state.rules.length || !backup) m.reset();
      else m.apply(state,read(config+'device-groups.json',{items:[]}),lans(),backup);
      return {revision:state.revision,available:!!backup};
    } catch(err) {
      console.error('WAN preferences:',err.message);
      try { m.reset(); } catch(e) { console.error('Policy cleanup:',e.message); }
      return {error:true};
    }
  }};
}
function audit(state,status,run) {
  const policy=status.routingPolicy;
  if (policy?.error || policy?.revision!==check(state).revision) throw Error('WAN preferences pending or failed');
  if (!policy.available || !state.rules.some(r=>r.wan==='backup')) return;
  const rules=run('ip','-4','rule','show').split('\n').map(l=>l.trim().replace(/\s+/g,' '));
  for (const [priority,target] of [[table-1,'main suppress_prefixlength 0'],[table,String(table)]]) {
    const rows=rules.filter(l=>l.startsWith(priority+':'));
    if (rows.length!==1 || !rows[0].includes('fwmark '+mark+'/'+MASK_REG+' lookup '+target))
      throw Error('WAN policy lookup changed at '+priority);
  }
  const routes=JSON.parse(run('ip','-j','-4','route','show','table',String(table)));
  if (routes.length!==1 || routes[0].dst!=='default' || routes[0].dev!==status.name ||
      routes[0].gateway!==status.gateway) throw Error('WAN policy gateway changed');
  run('nft','list','chain','ip','firewalla_pbr','fw_route_in');
  run('nft','list','chain','ip','firewalla_pbr','fw_classify');
}

// Called only by the standby installer's private network namespace.
function selftest(lans,ip,dev) {
  const text=render({revision:1,rules:[
    {scope:'02:00:00:00:00:01',wan:'backup'},{scope:'vlan:20',wan:'primary'}
  ]},{items:[]},[...lans,{vid:20,lan:'fwv20',network:'10.20.0.0/24'}]);
  const rows=layout({name:'backup',gateway:'10.0.2.1'});
  for (const [kind,...args] of rows) ip(kind,'add',...args);
  nft(['-f','-'],text);
  if (dev('192.0.2.1','mark',mark)!=='backup' || dev('10.0.1.1','mark',mark)!=='primary' ||
      dev('192.0.2.1')!=='primary') throw Error('Policy lookup failed');
  nft(['delete','table','ip','firewalla_pbr']);
  for (const [kind,...args] of rows.reverse()) ip(kind,'del',...args);
}
module.exports={classifier,validateTargets,nft,empty,check,change,handle,referenced,layout,render,manager,runtime,audit,selftest};
