'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const {compile,combined,update} = require(process.cwd()+'/standalone/policies');
const mac = '02:00:00:00:00:AB';
const manual = [{type:'ip',target:'192.0.2.1',action:'allow',seq:1}];

function fixture(t) {
  const root = fs.mkdtempSync(os.tmpdir()+'/device.')+'/';
  t.after(()=>fs.rmSync(root,{recursive:true}));
  fs.mkdirSync(root+'run');
  fs.writeFileSync(root+'policies.json',JSON.stringify(manual));
  const opts = {config:root,runtime:root+'run/',install:p=>{opts.plan=p;}};
  update('init',null,opts);
  return opts;
}

test('pause precedes manual allow and survives reload, restart and repeated clicks',t=>{
  const opts = fixture(t);
  const pause = {mac:mac.toLowerCase(),blocked:true};
  for (const action of ['device','device','reload','init']) {
    const state = update(action,pause,opts);
    assert.deepEqual(state.blocked,[mac]);
    assert.equal(state.rules,2);
    assert.match(opts.plan.input,/--mac-source 02:00:00:00:00:AB -j DROP\n-A FIREWALLA_POLICY .* -j RETURN/);
  }
  update('device',{mac,blocked:false},opts);
  assert.equal(opts.plan.input,compile(manual).input);
  assert.equal(fs.readFileSync(opts.config+'policies.json','utf8'),JSON.stringify(manual));
});

test('reject malformed device requests and unapplied manual edits',t=>{
  const opts = fixture(t);
  for (const req of [{mac,blocked:1},{mac,blocked:true,file:'x'},{mac:'FF:FF:FF:FF:FF:FF',blocked:true}])
    assert.throws(()=>update('device',req,opts));
  fs.writeFileSync(opts.config+'policies.json','[]');
  assert.throws(()=>update('device',{mac,blocked:true},opts),/Reload/);
  assert.throws(()=>combined([],Array(513).fill(mac)));
});

test('failed kernel apply keeps saved block and status intact',t=>{
  const opts = fixture(t);
  update('device',{mac,blocked:true},opts);
  opts.install = ()=>{throw Error('restore failed');};
  assert.throws(()=>update('device',{mac,blocked:false},opts),/restore failed/);
  assert.deepEqual(JSON.parse(fs.readFileSync(opts.config+'device-blocks.json')),[mac]);
  assert.deepEqual(JSON.parse(fs.readFileSync(opts.runtime+'policies.json')).blocked,[mac]);
});

test('socket client sends exactly one request and waits for the response',async t=>{
  const path = fs.mkdtempSync('/tmp/fw-device-');
  const server = require('node:net').createServer({allowHalfOpen:true},socket=>{
    let text = '';
    socket.on('data',chunk=>{text+=chunk;});
    socket.on('end',()=>socket.end(text));
  });
  t.after(()=>{server.close();fs.rmSync(path,{recursive:true});});
  server.listen(path+'/sock');
  await require('node:events').once(server,'listening');
  const {sendDevice} = require(process.cwd()+'/standalone/policies');
  for (const message of ['status',{mac,blocked:true}])
    assert.deepEqual(await sendDevice(message,path+'/sock'),message);
});

test('quarantine survives startup and release preserves an independent internet block',t=>{
  const opts = fixture(t);
  let active;
  opts.isolate = list=>{active=list;};
  update('device',{mac,blocked:true},opts);
  const original = opts.plan.input;
  update('device',{mac,quarantined:true},opts);
  assert.deepEqual(active,[mac]);
  active = [];
  update('init',null,opts);
  assert.deepEqual(active,[mac]);
  assert.equal(opts.plan.input,original);
  const state = update('device',{mac,quarantined:false},opts);
  assert.deepEqual(active,[]);
  assert.deepEqual(state.blocked,[mac]);
  assert.deepEqual(state.quarantined,[]);
});

test('failed quarantine apply leaves the previous persistent policy and status',t=>{
  const opts = fixture(t);
  opts.isolate = ()=>{throw Error('kernel rejected');};
  assert.throws(()=>update('device',{mac,quarantined:true},opts),/kernel rejected/);
  assert.ok(!fs.existsSync(opts.config+'device-quarantine.json'));
  assert.deepEqual(JSON.parse(fs.readFileSync(opts.runtime+'policies.json')).quarantined,[]);
});

test('quarantine checks one LAN-scoped nft batch for both directions',()=>{
  const {batch,commit} = require(process.cwd()+'/standalone/quarantine');
  const input = batch('enp5s0',[mac],true);
  assert.match(input,/hook ingress device "enp5s0"/);
  assert.match(input,/hook egress device "enp5s0"/);
  assert.match(input,/ether saddr @fw_quarantine_macs counter drop/);
  assert.match(input,/ether daddr @fw_quarantine_macs counter drop/);
  assert.doesNotMatch(input,/flush ruleset|enp4s0/);
  for (const bad of ['lo','enp5s0; bad','']) assert.throws(()=>batch(bad,[mac],false));
  for (const bad of ['FF:FF:FF:FF:FF:FF','bad',mac+';']) assert.throws(()=>batch('enp5s0',[bad],false));
  const runs = [];
  commit(input,(args,body)=>runs.push([args,body]));
  assert.deepEqual(runs,[[['--check','-f','-'],input],[['-f','-'],input]]);
});

const {automatic} = require(process.cwd()+'/standalone/policies');
const quarantine = require(process.cwd()+'/standalone/quarantine');
const fresh = '02:00:00:00:00:CD';

test('new MACs require approval across disable and restart, independent of manual rules',t=>{
  const opts = fixture(t);
  let applied;
  opts.isolate = (manual,action,auto)=>{applied={manual,auto};};
  opts.discover = ()=>[mac,fresh,fresh];
  update('device',{mac,quarantined:true},opts);
  update('device',{mac,blocked:true},opts);
  automatic({enabled:true,known:[mac]},opts);
  assert.deepEqual(applied.manual,[mac]);
  assert.deepEqual(automatic('sync',opts).auto.pending,[fresh]);
  automatic({enabled:false,known:[]},opts);
  assert.deepEqual(applied.auto.pending,[fresh]);
  assert.match(quarantine.batch('lan0',[],false,applied.auto),/02:00:00:00:00:CD/);
  automatic({enabled:true,known:[mac,fresh]},opts);
  assert.deepEqual(applied.auto.approved,[mac]);
  assert.throws(()=>automatic({approve:mac},opts));
  automatic({approve:fresh},opts);
  const reboot = update('init',null,opts);
  assert.deepEqual(reboot.auto,{enabled:true,approved:[mac,fresh],pending:[]});
  assert.deepEqual(reboot.quarantined,[mac]);
  assert.deepEqual(reboot.blocked,[mac]);
  assert.deepEqual(automatic('sync',opts).auto.pending,[]);
});

test('new-device gate blocks on first packet even with no approved MACs or a full discovery set',()=>{
  const input = quarantine.batch('lan0',[mac],false,{enabled:true,approved:[],pending:[]});
  assert.match(input,/ingress_mac ether saddr @fw_quarantine_macs counter drop[\s\S]*ingress_mac ether saddr @fw_approved accept/);
  assert.match(input,/add @fw_pending \{ ether saddr \}\nadd rule .* ingress_mac counter drop/);
  assert.match(input,/egress_mac ether daddr @fw_approved accept\nadd rule .* egress_mac counter drop/);
  const response = {nftables:[{set:{name:'fw_pending',elem:[{elem:{val:mac.toLowerCase()}},fresh,'invalid']}}]};
  assert.deepEqual(quarantine.seen(()=>JSON.stringify(response)),[mac,fresh]);
});

test('invalid baseline or rejected firewall change cannot enable automatic quarantine',t=>{
  const opts = fixture(t);
  opts.isolate = ()=>{throw Error('rejected');};
  assert.throws(()=>automatic({enabled:true,known:['bad']},opts),/Invalid/);
  assert.throws(()=>automatic({enabled:true,known:[mac]},opts),/rejected/);
  assert.ok(!fs.existsSync(opts.config+'new-devices.json'));
  assert.equal(JSON.parse(fs.readFileSync(opts.runtime+'policies.json')).auto.enabled,false);
});

test('revoke immediately denies a trusted MAC and persists until reapproved with either switch setting',t=>{
  const opts = fixture(t);
  let input;
  opts.discover = ()=>[];
  opts.isolate = (manual,action,auto)=>{input=quarantine.batch('lan0',manual,true,auto);};
  automatic({enabled:true,known:[mac,fresh]},opts);
  update('device',{mac,blocked:true},opts);
  update('device',{mac:fresh,quarantined:true},opts);
  const revoked = automatic({revoke:mac},opts);
  assert.deepEqual(revoked.auto,{enabled:true,approved:[fresh],pending:[mac]});
  assert.doesNotMatch(input,/fw_approved .*02:00:00:00:00:AB/);
  assert.match(input,/ingress_mac counter drop/);
  assert.throws(()=>automatic({revoke:mac},opts));
  assert.deepEqual(update('init',null,opts).auto,revoked.auto);
  automatic({approve:mac},opts);
  automatic({enabled:false,known:[]},opts);
  automatic({revoke:mac},opts);
  assert.match(input,/fw_quarantine_macs .*02:00:00:00:00:AB/);
  const restored = automatic({approve:mac},opts);
  assert.deepEqual(restored.blocked,[mac]);
  assert.deepEqual(restored.quarantined,[fresh]);
  assert.deepEqual(restored.auto.pending,[]);
  assert.doesNotMatch(input,/fw_quarantine_macs .*02:00:00:00:00:AB/);
});

test('failed revoke never publishes a false quarantine or loses approval',t=>{
  const opts = fixture(t);
  opts.discover = ()=>[];
  opts.isolate = ()=>{};
  automatic({enabled:true,known:[mac]},opts);
  assert.throws(()=>automatic({revoke:mac,extra:true},opts));
  assert.throws(()=>automatic({revoke:fresh},opts));
  opts.isolate = ()=>{throw Error('kernel failed');};
  assert.throws(()=>automatic({revoke:mac},opts),/kernel failed/);
  assert.deepEqual(JSON.parse(fs.readFileSync(opts.config+'new-devices.json')).approved,[mac]);
  assert.deepEqual(JSON.parse(fs.readFileSync(opts.runtime+'policies.json')).auto.approved,[mac]);
});

const {reason,validate}=require(process.cwd()+'/alarm/ScheduleCore');
const night={mode:'bedtime',days:[0],start:'21:00',end:'07:00'};
const weekly={zone:'UTC',windows:[night]};
test('overnight windows use start days, inclusive starts, exclusive ends and bedtime precedence',()=>{
  const schedule={zone:'UTC',windows:[night,{mode:'access',days:[0],start:'19:00',end:'23:00'}]};
  assert.equal(reason(schedule,Date.parse('2026-01-04T18:59Z')),'Outside access hours');
  assert.equal(reason(schedule,Date.parse('2026-01-04T19:00Z')),null);
  assert.equal(reason(schedule,Date.parse('2026-01-04T21:00Z')),'Bedtime');
  assert.equal(reason(weekly,Date.parse('2026-01-05T06:59Z')),'Bedtime');
  assert.equal(reason(weekly,Date.parse('2026-01-05T07:00Z')),null);
  assert.equal(reason(weekly,Date.parse('2026-01-05T22:00Z')),null);
});
test('weekly rules use local wall time through DST and reject invalid input',()=>{
  const s={zone:'America/New_York',windows:[{...night,days:[6]}]};
  for (const time of ['2026-11-01T05:30Z','2026-11-01T06:30Z','2026-03-08T10:59Z'])
    assert.equal(reason(s,Date.parse(time)),'Bedtime');
  assert.equal(reason(s,Date.parse('2026-03-08T11:00Z')),null);
  assert.throws(()=>validate({...s,zone:'Invalid/City'}));
  assert.throws(()=>validate({...s,windows:Array(9).fill(night)}));
  for (const bad of [{days:[7]},{days:[]},{days:[3,3]},{mode:'shell'},{end:'21:00'},{start:'24:00'},{cmd:'test'}])
    assert.throws(()=>validate({...s,windows:[{...night,...bad}]}));
});
test('minute reconciliation restores schedules at boot and preserves manual blocks and quarantine',t=>{
  const o=fixture(t);
  o.now=Date.parse('2026-01-04T20:59Z');
  update('device',{mac,schedule:weekly},o);
  const plan=o.plan;
  update('tick',null,o);
  assert.equal(o.plan,plan);
  o.now+=60000;
  assert.equal(update('tick',null,o).scheduled[mac],'Bedtime');
  assert.ok(o.plan.input.indexOf('DROP')>=0 && o.plan.input.indexOf('DROP')<o.plan.input.indexOf('RETURN'));
  assert.equal(update('init',null,o).scheduled[mac],'Bedtime');
  update('device',{mac,blocked:true},o);
  update('device',{mac,quarantined:true},{...o,isolate:()=>{}});
  o.now+=10*3600000;
  const state=update('tick',null,{...o,isolate:()=>assert.fail()});
  assert.deepEqual(state.scheduled,{});
  assert.deepEqual(state.blocked,[mac]);
  assert.deepEqual(state.quarantined,[mac]);
  assert.match(o.plan.input,/DROP/);
  assert.deepEqual(update('device',{mac,schedule:null},o).schedules,{});
});
test('failed firewall replacement leaves previous schedule intact',t=>{
  const o=fixture(t);
  update('device',{mac,schedule:weekly},o);
  assert.throws(()=>update('device',{mac,schedule:null},{...o,install:()=>{throw Error('failed')}}));
  assert.deepEqual(update('init',null,o).schedules[mac],weekly);
});

const member='02:00:00:00:00:BC';
const club={name:'Kids',members:[mac,member],blocked:false,schedule:weekly};
const writeGroup=(o,revision,uid,value)=>update('device',{group:{revision,uid,value}},o);

test('group bedtime, overlap, removal and individual pauses survive reboot and ticks',t=>{
  const o=fixture(t);
  o.now=Date.parse('2026-01-04T20:59Z');
  const first=writeGroup(o,0,null,club);
  assert.deepEqual(first.scheduled,{});
  o.now+=60000;
  assert.equal(update('tick',null,o).scheduled[member],'Kids · Bedtime');
  assert.ok(o.plan.input.indexOf('DROP')<o.plan.input.indexOf('RETURN'));
  const pause={name:'School',members:[member],blocked:true,schedule:null};
  writeGroup(o,1,null,pause);
  update('device',{mac,blocked:true},o);
  assert.equal(update('init',null,o).groupReasons['2'],'Internet paused');
  assert.equal((o.plan.input.match(/DROP/g)||[]).length,2);
  o.now+=10*3600000;
  const state=update('tick',null,o);
  assert.deepEqual(state.scheduled,{[member]:'School · Internet paused'});
  assert.deepEqual(state.blocked,[mac]);
  const changed=writeGroup(o,2,'2',{...pause,name:'Homework',members:[mac]});
  assert.equal(changed.scheduled[mac],'Homework · Internet paused');
  assert.equal((o.plan.input.match(/DROP/g)||[]).length,1);
  assert.deepEqual(writeGroup(o,3,'2',null).scheduled,{});
  assert.match(o.plan.input,/DROP/);
  assert.deepEqual(update('init',null,o).blocked,[mac]);
});
test('reject stale edits, invalid membership, unsafe payloads and roll back failed group writes',t=>{
  const o=fixture(t);
  writeGroup(o,0,null,club);
  assert.throws(()=>writeGroup(o,0,'1',null));
  assert.throws(()=>writeGroup(o,1,null,club));
  for (const bad of [{members:[mac,mac]},{members:['invalid']},{name:' '},{blocked:1},{schedule:{}},{x:1}])
    assert.throws(()=>writeGroup(o,1,'1',{...club,...bad}));
  assert.throws(()=>writeGroup({...o,install:()=>{throw Error('kernel')}},1,'1',null));
  assert.equal(update('init',null,o).groups.items[0].name,'Kids');
});

const outbound={scope:mac,action:'block',type:'ip',target:'203.0.113.0/24',protocol:'tcp',port:'443',disabled:false};
const writeRule=(o,revision,uid,value)=>update('device',{rule:{revision,uid,value}},o);
test('custom group scopes follow members and device exceptions never bypass pauses',t=>{
  const o=fixture(t);
  const group={...club,schedule:null};
  writeGroup(o,0,null,group);
  writeRule(o,0,null,{...outbound,scope:'tag:1'});
  writeRule(o,1,null,{...outbound,action:'allow'});
  const rules=o.plan.input.split('\n').filter(l=>l.includes('203.0.113.0/24'));
  assert.equal(rules.length,3);
  assert.ok(rules[0].includes(mac)&&rules[0].endsWith('RETURN'));
  assert.ok(rules[1].endsWith('DROP'));
  update('device',{mac,blocked:true},o);
  assert.ok(o.plan.input.indexOf('DROP')<o.plan.input.indexOf('RETURN'));
  writeGroup(o,1,'1',{...group,members:[mac]});
  assert.ok(!o.plan.input.includes(member));
  writeGroup(o,2,'1',null);
  assert.equal(o.plan.input.split('\n').filter(l=>l.includes('203.0.113.0/24')).length,1);
  writeRule(o,2,'1',null);
  assert.equal(update('init',null,o).custom.items.length,1);
});
test('port-only matches both transports, supports changes and rejects invalid rules',t=>{
  const o=fixture(t);
  const value={...outbound,type:'port',protocol:'any',port:'8000-8100',target:''};
  writeRule(o,0,null,value);
  assert.match(o.plan.input,/-p tcp .*--dport 8000:8100/);
  assert.match(o.plan.input,/-p udp .*--dport 8000:8100/);
  assert.throws(()=>writeRule(o,0,'1',null));
  for (const bad of [{target:'192.0.2.3/24'},{scope:'tag:99'},{type:'domain',target:'*.*'},
    {port:'65536'},{port:'0'},{port:'22 -j DROP'},{port:'8-1'},{protocol:'icmp'},{addresses:[]},{disabled:1}])
    assert.throws(()=>writeRule(o,1,'1',{...outbound,...bad}));
  writeRule(o,1,'1',{...value,disabled:true});
  assert.doesNotMatch(o.plan.input,/8000:8100/);
  assert.throws(()=>writeRule({...o,install:()=>{throw Error('kernel')}},2,'1',null));
  assert.equal(update('init',null,o).custom.items[0].disabled,true);
});
test('exact domains track A answers, keep stale blocks and suspend stale allows',t=>{
  const o=fixture(t);
  const domain={...outbound,type:'domain',target:'host.example'};
  let ips=['192.0.2.3','192.0.2.4'];
  o.lookup=names=>{assert.deepEqual(names,[domain.target]); return {[domain.target]:ips};};
  writeRule(o,0,null,domain);
  writeRule(o,1,null,{...domain,action:'allow'});
  assert.match(o.plan.input,/192\.0\.2\.3.*RETURN/);
  ips=['192.0.2.5'];
  update('tick',null,o);
  assert.doesNotMatch(o.plan.input,/192\.0\.2\.3/);
  assert.match(o.plan.input,/192\.0\.2\.5.*DROP/);
  ips=[];
  assert.ok(update('tick',null,o).addresses[domain.target].stale);
  assert.match(o.plan.input,/192\.0\.2\.5.*DROP/);
  assert.doesNotMatch(o.plan.input,/192\.0\.2\.5.*RETURN/);
  update('init',null,o);
  assert.doesNotMatch(o.plan.input,/192\.0\.2\.3.*RETURN/);
});
test('shared DomainBlock timeout and failed lookups return no new addresses',async()=>{
  const {resolve4WithTimeout}=require(process.cwd()+'/net2/DomainLookup');
  assert.deepEqual(await resolve4WithTimeout(()=>Promise.reject(Error('timeout')),'host.example',30),[]);
  assert.deepEqual(await resolve4WithTimeout(()=>new Promise(()=>{}),'host.example',10),[]);
  assert.deepEqual(await resolve4WithTimeout(async()=>['192.0.2.1'],'host.example',10),['192.0.2.1']);
});

const appRule={...outbound,type:'app',target:'youtube',protocol:'any',port:''};
test('application blocks use original wildcard inclusions, exclusions and locally resolved IPs',()=>{
  const core=require(process.cwd()+'/standalone/custom-rules');
  const state={items:[{...appRule,uid:'1'}]};
  const now=1800000000000;
  const row=(host,smac=mac)=>({host,smac,ts:now/1000-10,du:5,dh:'9.9.9.9'});
  const rows=[row('a.googlevideo.com'),row('redirector.googlevideo.com'),row('googlevideo.com.evil.test'),
    row('b.googlevideo.com',member),row('www.google.com'),row('a.nflxvideo.net'),row('bad;cmd.googlevideo.com')];
  const cache=core.refresh(state,{},names=>{
    assert.ok(names.includes('www.youtube.com'));
    assert.deepEqual(names.filter(n=>n.includes('googlevideo')),['a.googlevideo.com']);
    return {'a.googlevideo.com':['1.2.3.4'],'www.youtube.com':['1.2.3.4','192.168.1.1']};
  },now,{items:[]},rows);
  const lines=core.expand(state,{items:[]},cache,()=>true);
  assert.equal(lines.length,1);
  assert.ok(lines[0].includes('1.2.3.4/32') && lines[0].includes(mac) && lines[0].endsWith('DROP'));
  assert.equal(core.apps.describe(state,cache)['1'].addresses,1);
  const stale=core.refresh(state,cache,()=>({}),now+60000);
  assert.equal(core.apps.describe(state,stale)['1'].resolved,0);
  assert.deepEqual(core.expand(state,{items:[]},stale,()=>true),lines);
  assert.ok(!core.refresh(state,stale,null,now+1900000)['a.googlevideo.com']);
});
test('category blocks follow group membership and support individual allow exceptions and removal',t=>{
  const o=fixture(t);
  const group={...club,schedule:null};
  writeGroup(o,0,null,group);
  o.lookup=names=>{
    assert.ok(names.includes('www.netflix.com')&&names.includes('www.youtube.com'));
    assert.ok(!names.includes('www.instagram.com'));
    return {'www.netflix.com':['1.2.3.4'],'www.youtube.com':['8.8.4.4']};
  };
  const value={...appRule,scope:'tag:1',type:'category',target:'av'};
  writeRule(o,0,null,value);
  assert.equal((o.plan.input.match(/DROP/g)||[]).length,4);
  writeRule(o,1,null,{...outbound,target:'1.2.3.4',action:'allow'});
  assert.ok(o.plan.input.indexOf('1.2.3.4/32 -p tcp')<o.plan.input.indexOf('DROP'));
  writeGroup(o,1,'1',{...group,members:[member]});
  assert.equal((o.plan.input.match(/DROP/g)||[]).length,2);
  update('init',null,o);
  assert.equal((o.plan.input.match(/DROP/g)||[]).length,2);
  writeRule(o,2,'1',{...value,disabled:true});
  assert.doesNotMatch(o.plan.input,/DROP/);
  writeRule(o,3,'1',null);
  for (const bad of [{action:'allow'},{target:'unknown'},{target:'__proto__'},{protocol:'tcp'},{port:'22'}])
    assert.throws(()=>writeRule(o,4,null,{...appRule,...bad}));
});
test('catalog is locally available and category seed membership is consistent',()=>{
  const {catalog,hosts}=require(process.cwd()+'/standalone/apps');
  assert.equal(new Set(catalog.apps.map(a=>a.id)).size,catalog.apps.length);
  for (const [category] of Object.entries(catalog.categories)) {
    const seeds=hosts({type:'category',target:category},{});
    assert.ok(seeds.length);
    for (const app of catalog.apps.filter(a=>a.category===category))
      assert.ok(hosts({type:'app',target:app.id},{}).every(h=>seeds.includes(h)));
  }
});
