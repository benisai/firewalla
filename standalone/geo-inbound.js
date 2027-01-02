'use strict';

// Mangle INPUT/FORWARD see the translated destination before filter accepts
// port forwards. Never grant access or modify FireRouter's filter hook order.
const fs=require('node:fs');
const {isIPv4}=require('node:net');
const {execFileSync}=require('node:child_process');
const {Rule}=require('../net2/Iptables');
const {nameOK}=require('../firerouter/core/standby');
const custom=require('./custom-rules');
const stats=require('./rule-stats');
const chain='FW_GEO_IN';
const hooks=['INPUT','FORWARD'].map(c=>c+' -m conntrack --ctstate NEW --ctdir ORIGINAL -j '+chain);
const active=r=>custom.geo.managed(r)&&!r.disabled&&custom.direction(r)!=='outbound';
function context(state,groups,config,validMac) {
  if (!state.items.some(active)) return null;
  const read=name=>JSON.parse(fs.readFileSync(config+name+'.json'));
  const wans=[require('../firerouter/core/ubuntu').render(read('network')).wan];
  if (fs.existsSync(config+'standby.json')) wans.push(read('standby').name);
  const records=fs.existsSync(config+'addressing.json')?read('addressing').reservations:[];
  const clients=new Set(),pending={};
  for (const r of custom.orderedRules(state,groups,validMac).filter(active)) {
    for (const mac of r.members) if (mac) {
      clients.add(mac);
      if (!records.some(a=>a.mac===mac)) pending[r.uid]=(pending[r.uid]||0)+1;
    }
  }
  return {wans,bindings:records.filter(a=>clients.has(a.mac)),pending};
}
function render(state,groups,ctx,config,validMac,digest) {
  if (!ctx) return [];
  const {wans,bindings}=ctx;
  if (!wans.length||!wans.every(nameOK)||bindings.some(b=>!validMac(b.mac)||!isIPv4(b.ip)||
      !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,14}$/.test(b.lan)||wans.includes(b.lan)))
    throw Error('Invalid inbound GeoIP interfaces or reservation');
  const {client,port}=require('./hardening').management(JSON.parse(fs.readFileSync(config+'hardening.json')).connection);
  const lines=[];
  const ids=new Map(state.items.map(r=>[r.uid,stats.identity(r)]));
  for (const r of custom.orderedRules(state,groups,validMac).filter(active)) {
    // Never treat a missing binding or empty group as a wildcard.
    const targets=r.members.includes(null)?[null]:bindings.filter(b=>r.members.includes(b.mac));
    for (const wan of wans) for (const dst of targets) {
      const rule=new Rule().chn(chain).iif(wan);
      if (r.lan) rule.oif(r.lan);
      if (dst) rule.oif(dst.lan).dst(dst.ip);
      rule.set(custom.geo.setName(r,digest),'src').mdl('comment','--comment ow_'+ids.get(r.uid));
      lines.push('-A '+rule.jmp('DROP').essential());
      if (lines.length>32768) throw Error('Too many inbound geographic rules');
    }
  }
  if (!lines.length) return [];
  // RETURN continues through the existing host firewall. Never exempt forwarded traffic.
  const local='-A '+chain+' -m addrtype --dst-type LOCAL ';
  return [local+'-p udp --sport 67 --dport 68 -j RETURN',
    local+'-s '+client+' -p tcp --dport '+port+' -j RETURN',
    local+'-s '+client+' -p tcp --dport 80 -j RETURN',...lines];
}
function transaction(next,old) {
  if (!next.length&&!old.length) return '';
  const op=!old.length?'up':!next.length?'down':'replace';
  return require('./dns-policy').transaction('mangle',{chains:[chain],hooks,lines:next},op);
}
function cleanup(runtime='/run/firewalla-network/') {
  const path=runtime+'policies.json';
  if (!fs.existsSync(path)||!JSON.parse(fs.readFileSync(path)).geoIncoming) return;
  execFileSync('/usr/sbin/iptables-restore',['--wait','5','--noflush'],{input:transaction([],[true]),timeout:10000});
}
function audit(state,run) {
  const activeRules=custom.effective(state.custom,state.ruleContext);
  const ctx=context(activeRules,state.groups,'/etc/firewalla/',require('./policies').validMac);
  if (!ctx) return;
  if (JSON.stringify(state.geoContext)!==JSON.stringify(ctx)) throw Error('Inbound GeoIP bindings pending');
  const expected=render(activeRules,state.groups,ctx,'/etc/firewalla/',require('./policies').validMac,state.geoVersion);
  if (!!expected.length!==state.geoIncoming) throw Error('Inbound GeoIP state mismatch');
  if (!expected.length) return;
  const ipt=(...args)=>run('iptables','-w','5','-t','mangle',...args);
  for (const hook of hooks) ipt('-C',...hook.split(' '));
  const actual=ipt('-S',chain).split('\n').filter(l=>l.startsWith('-A ')&&!l.includes(' -j LOG '));
  if (actual.length!==expected.length) throw Error('Unexpected GeoIP rule count');
  for (const [i,line] of expected.entries()) {
    const token=actual[i].match(/ow_[a-f0-9]{16}_([a-f0-9]{12})/);
    if (actual[i].split(' -j ')[1]!==line.split(' -j ')[1]) throw Error('Unexpected GeoIP verdict');
    const live=line.replace(/ow_[a-f0-9]{16}/,id=>id+'_'+token?.[1]);
    ipt('-C',...live.slice(3).split(' '));
  }
}
function selftest(apply,validMac) {
  if (fs.readlinkSync('/proc/self/ns/net')===fs.readlinkSync('/proc/1/ns/net')) throw Error('Expected isolated namespace');
  const dir=fs.mkdtempSync('/run/firewalla-inbound.')+'/';
  const rule={uid:'1',type:'country',target:'AD',action:'block',direction:'bidirection',
    scope:'firewall',disabled:false,port:'',protocol:'any'};
  const example={items:[rule,{...rule,uid:'2',scope:'02:00:00:00:00:01'}]};
  const ctx={wans:['testwan'],bindings:[{lan:'testlan',ip:'192.0.2.20',mac:example.items[1].scope}]};
  const input='*filter\n-F FIREWALLA_POLICY\nCOMMIT\n';
  try {
    fs.writeFileSync(dir+'hardening.json',JSON.stringify({connection:'192.0.2.1 50000 192.0.2.2 22'}));
    custom.geo.manager(dir).prepare(new Set([custom.geo.setName(rule)]));
    const ingress=render(example,{items:[]},ctx,dir,validMac);
    apply({input,ingress});
    apply({input,ingress,priorIngress:ingress});
    const list=execFileSync('/usr/sbin/iptables',['-t','mangle','-S',chain],{encoding:'utf8'});
    if ((list.match(/ -j DROP/g)||[]).length!==2) throw Error('Inbound GeoIP self-test failed');
    apply({input,priorIngress:ingress});
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
}
module.exports={context,render,transaction,cleanup,hooks,chain,audit,selftest};
