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
