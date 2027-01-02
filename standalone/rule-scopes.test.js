'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const rules=require('./custom-rules');
const {update,validMac}=require('./policies');
const {trace}=require('./diagnostics');
const v6=require('./ipv6');
const mac='02:00:00:00:00:01',other='02:00:00:00:00:02';
const groups={items:[{uid:'1',members:[mac],name:'Kids'}]};
const rule={scope:'firewall',action:'block',type:'port',target:'',protocol:'tcp',port:'443',disabled:false};
const window={mode:'access',days:[1],start:'22:00',end:'06:00'};
const schedule={zone:'America/New_York',windows:[window]};
const start=Date.parse('2026-01-06T03:00Z');
const hour=3600000;
function fixture(t) {
  const config=fs.mkdtempSync(require('node:os').tmpdir()+'/scopes-')+'/';
  t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
  const runtime=config+'runtime/';
  fs.mkdirSync(runtime);
  fs.copyFileSync('firerouter/network/ubuntu.example.json',config+'network.json');
  fs.writeFileSync(config+'hardening.json',JSON.stringify({connection:'192.0.2.1 12345 192.0.2.2 22'}));
  fs.writeFileSync(config+'vlans.json',JSON.stringify({revision:1,parent:'enp2s0',items:[
    {vid:20,name:'Guest',enabled:true,ipv4:{gateway:'10.20.0.1',from:'10.20.0.100',to:'10.20.0.249'}}]}));
  const o={config,runtime,now:start,install:plan=>{o.plan=plan;},shape:()=>{},isolate:()=>{},
    geography:{prepare:s=>{o.sets=s;},prune:()=>{}}};
  update('init',null,o);
  return o;
}
const add=(o,value,revision=0)=>update('device',{rule:{revision,uid:null,value}},o);
const check=(s,network,ip='192.0.2.55',device=mac)=>trace({ip,mac:device,network,protocol:'tcp',port:443},s,[]);
const render=(o,state)=>v6.firewall({wan:'enp1s0'},{rules:[]},new Map(),[],o.plan.input,{},true,state).lines;
test('scope priority and diagnostics agree on both IP families',t=>{
  const o=fixture(t),nets=rules.networks(o.config);
  const custom={items:[rule,{...rule,scope:'intf:20',action:'allow'},{...rule,scope:'tag:1'},
    {...rule,scope:mac,action:'allow'}].map((r,i)=>({...r,uid:String(i+1)}))};
  const s={custom,groups,geoData:rules.geo.info(),ruleContext:rules.context(custom,nets,start)};
  const live=rules.effective(custom,s.ruleContext);
  for (const six of [false,true]) {
    const lines=rules.expand(live,groups,{},validMac,false,undefined,six);
    assert.match(lines[0],/--mac-source .*RETURN$/);
    assert.match(lines[1],/--mac-source .*DROP$/);
    assert.match(lines[2],/-i fwv20 .*RETURN$/);
    assert.doesNotMatch(lines[3],/-i |--mac-source/);
    const ip=six?'2001:db8::1':'192.0.2.1';
    assert.deepEqual(check(s,'intf:20',ip).matches.map(r=>r.action),['allow','block','allow','block']);
    assert.equal(check(s,'intf:0',ip,other).decision,'block');
    assert.equal(check(s,'intf:20',ip,other).decision,'allow');
  }
  assert.throws(()=>check(s,'intf:21'));
});
test('overnight rule activates, expires, survives reboot as inactive and rolls back on failure',t=>{
  const o=fixture(t);
  o.now=start-1;
  const expiresAt=start+hour;
  let s=add(o,{...rule,scope:'intf:20',schedule,expiresAt});
  assert.equal(s.ruleContext.inactive[1],'Outside schedule');
  assert.doesNotMatch(o.plan.input,/fwv20/);
  o.now=start;
  s=update('tick',null,o);
  assert.match(o.plan.input,/-i fwv20 /);
  assert.ok(render(o,s).some(l=>l.includes('-i fwv20 ')));
  assert.equal(check(s,'intf:20').decision,'block');
  o.now=expiresAt;
  assert.throws(()=>update('tick',null,{...o,install:()=>{throw Error('kernel');}}),/kernel/);
  assert.equal(check(JSON.parse(fs.readFileSync(o.runtime+'policies.json')),'intf:20').decision,'block');
  for (const action of ['tick','init']) {
    s=update(action,null,o);
    assert.equal(s.ruleContext.inactive[1],'Expired');
    assert.equal(s.custom.items.length,1);
    assert.doesNotMatch(o.plan.input,/fwv20/);
    assert.ok(!render(o,s).some(l=>l.includes('fwv20')));
    assert.equal(check(s,'intf:20').decision,'pass');
  }
});
test('network Geo-Blocking targets the forwarded network only and pauses all hooks together',t=>{
  const o=fixture(t);
  let s=add(o,{...rule,type:'country',target:'US',protocol:'any',port:'',scope:'intf:20',direction:'bidirection',schedule});
  assert.match(o.plan.ingress.at(-1),/-o fwv20 .* src /);
  assert.equal(o.sets.size,2);
  const lines=render(o,s).filter(l=>l.includes('fw_geo6_'));
  assert.equal(lines.length,2);
  assert.ok(lines.some(l=>l.includes('FW6_ROUTE')&&l.includes('-o fwv20')));
  assert.ok(!lines.some(l=>l.includes('FW6_HOST')));
  const q={mac:'firewall',ip:'2001:4860:4860::8888'};
  assert.equal(trace(q,s,[]).decision,'pass');
  assert.equal(trace({...q,network:'intf:20'},s,[]).decision,'block');
  o.now=start+8*hour;
  s=update('tick',null,o);
  assert.equal(o.sets.size,0);
  assert.equal(o.plan.ingress.length,0);
  assert.ok(o.plan.priorIngress.length);
  assert.equal(render(o,s).filter(l=>l.includes('fw_geo6_')).length,0);
});
test('invalid scopes and timing are rejected, missing networks never become global',t=>{
  const o=fixture(t);
  for (const bad of [{scope:'intf:21'},{scope:'intf:enp1s0'},{scope:'intf:020'},{expiresAt:-1},
    {expiresAt:'tomorrow'},{schedule:{...schedule,zone:'Unknown'}},{schedule:{...schedule,windows:[{...window,mode:'bedtime'}]}}])
    assert.throws(()=>add(o,{...rule,...bad}));
  add(o,{...rule,scope:'intf:20'});
  fs.unlinkSync(o.config+'vlans.json');
  const s=update('tick',null,o);
  assert.equal(s.ruleContext.inactive[1],'Network unavailable');
  assert.doesNotMatch(o.plan.input,/--dport 443/);
  assert.equal(check(s,'intf:0').decision,'pass');
});
test('global and LAN DNS guards respect IPv6 scope and expiry',t=>{
  for (const scope of ['intf:0','firewall']) {
    const o=fixture(t);
    o.lookup=()=>({});
    let s=add(o,{...rule,type:'domain',target:'host.example',scope,expiresAt:start+hour});
    assert.ok(render(o,s).includes('-A FW6_POLICY '+(scope==='firewall'?'':'-i enp2s0 ')+'-j DROP'));
    assert.equal(check(s,'intf:20','2001:db8::1').decision,scope==='firewall'?'block':'pass');
    o.now=start+hour;
    s=update('tick',null,o);
    assert.equal(render(o,s).filter(l=>l.startsWith('-A FW6_POLICY')).length,0);
  }
});

test('time budget activates real app rules and the timer removes them at midnight',t=>{
  const o=fixture(t);
  const end=require('./quotas').cycle('daily',o.now).end;
  o.lookup=names=>Object.fromEntries(names.map(n=>[n,{ips:['8.8.8.8'],ips6:['2606:4700::1']}]));
  const state=update('device',{budgets:{revision:0,grants:[],rules:[
    {scope:mac,type:'app',target:'youtube',minutes:1,until:end}]},groupRevision:0},o);
  assert.match(o.plan.input,/8\.8\.8\.8/);
  assert.ok(render(o,state).some(line=>line.includes('2606:4700::1')));
  o.now=end;
  const expired=update('tick',null,o);
  assert.equal(expired.ruleContext.timeRules.length,0);
  assert.doesNotMatch(o.plan.input,/8\.8\.8\.8/);
});
