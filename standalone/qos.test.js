'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const qos=require(process.cwd()+'/standalone/qos');
const {update}=require(process.cwd()+'/standalone/policies');
const a='02:00:00:00:00:01', b='02:00:00:00:00:02', c='02:00:00:00:00:03';
const groups={items:[{uid:'7',members:[a,b,c]},{uid:'8',members:[b]}]};
const profile={wan:'enp4s0',lan:'enp5s0'};
const line={revision:0,enabled:true,upload:12,download:90,rules:[
  {scope:'tag:7',priority:'low',upload:2,download:30},
  {scope:'tag:8',priority:'normal',upload:null,download:null},
  {scope:a,priority:'high',upload:4.5,download:null}
]};
test('HTB ceilings, FQ-CoDel, individual overrides and one shared class per group',()=>{
  assert.deepEqual(qos.classes(line,groups).map(q=>q.members),[[],[a],[b,c]]);
  const {tc,nft}=qos.plan(line,groups,profile);
  assert.equal(tc.match(/fq_codel/g).length,6);
  assert.match(tc,/fa10:11 htb prio 2 rate 200kbit ceil 4500kbit/);
  assert.match(tc,/fa20:11 htb prio 2 rate 200kbit ceil 90000kbit/);
  assert.match(tc,/fa20:12 htb prio 6 rate 200kbit ceil 30000kbit/);
  for (const m of [b,c]) assert.ok(tc.includes('indev enp4s0 dst_mac '+m+' classid fa20:12'));
  assert.ok(nft.includes('ether saddr { '+b+', '+c+' }'));
  assert.ok(nft.includes('iifname "enp5s0" oifname "enp4s0"'));
  assert.ok(nft.includes('0xc07fffff) | 0x1800000'));
  assert.ok(tc.includes('0x1800000/0x3f800000 fw'));
  assert.ok(!nft.includes(' drop'));
});
test('bounded settings and revision checks reject untrusted targets, rates and interface names',()=>{
  for (const patch of [{upload:null},{upload:0},{download:10001},{upload:1.111},{upload:'10mbit'},
    {revision:1},{rules:[line.rules[0],line.rules[0]]},{rules:[{...line.rules[0],scope:'tag:9'}]},
    {rules:[{...line.rules[0],priority:'1'}]},{rules:[{...line.rules[0],scope:b}]}])
    assert.throws(()=>qos.change(qos.empty,{...line,...patch},groups,new Set([a])));
  assert.throws(()=>qos.plan(line,groups,{...profile,wan:'eth0\ncmd'}));
  assert.throws(()=>qos.plan(line,groups,{...profile,lan:profile.wan}));
});
function fixture(t) {
  const config=fs.mkdtempSync(os.tmpdir()+'/qos.')+'/';
  const runtime=config+'run/';
  fs.mkdirSync(runtime);
  t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
  return {config,runtime,install:()=>{},isolate:()=>{}};
}
test('group changes reapply queues, failed changes roll back and restart restores settings',t=>{
  const o=fixture(t);
  const applied=[];
  o.shape=(state,groups)=>{if (state.upload===8) throw Error('tc failed'); applied.push(qos.classes(state,groups));};
  update('init',null,o);
  const value={name:'Kids',members:[b],blocked:false,schedule:null};
  update('device',{group:{revision:0,uid:null,value}},o);
  const settings={...line,rules:[{...line.rules[0],scope:'tag:1'}]};
  assert.equal(update('device',{qos:settings},o).qosActive,true);
  update('device',{group:{revision:1,uid:'1',value:{...value,members:[c]}}},o);
  assert.deepEqual(applied.at(-1)[1].members,[c]);
  assert.throws(()=>update('device',{qos:{...settings,revision:1,upload:8}},o),/tc failed/);
  assert.equal(applied.at(-1)[1].upload,2);
  const restored=update('init',null,o);
  assert.equal(restored.qos.upload,12);
  assert.equal(restored.qosActive,true);
  assert.equal(update('device',{qos:{...settings,revision:1,enabled:false}},o).qosActive,false);
});
test('manager refuses foreign queues, removes only its handles and rolls back partial setup',t=>{
  const {runtime}=fixture(t);
  let table=false, fail=false;
  const roots=new Map();
  function exec(tool,args,input) {
    if (tool==='nft') {
      if (args[0]==='list') return table?'table ip firewalla_qos\n':'';
      if (args[0]!=='--check') table=args[0]==='-f';
    } else if (args[0]==='-j') {
      return JSON.stringify([roots.get(args.at(-1))||{root:true,kind:'mq',handle:'0:'}]);
    } else if (args[0]==='-batch') {
      for (const [,dev,handle] of input.matchAll(/qdisc add dev (\w+) root handle (\w+:)/g)) {
        roots.set(dev,{root:true,kind:'htb',handle});
        if (fail) throw Error('kernel');
      }
    } else if (args[1]==='del') roots.delete(args[3]);
    else assert.fail('Unexpected command');
  }
  const manager=qos.manager(runtime,exec);
  const plan=qos.plan(line,groups,profile);
  roots.set(profile.lan,{kind:'cake',root:true,handle:'12:'});
  assert.throws(()=>manager.start(plan),/Existing/);
  assert.equal(roots.size,1);
  roots.clear();
  table=true;
  assert.throws(()=>manager.start(plan),/Reserved/);
  table=false;
  fail=true;
  assert.throws(()=>manager.start(plan),/kernel/);
  assert.equal(roots.size,0);
  fail=false;
  manager.start(plan);
  assert.equal(roots.size,2);
  manager.remove();
  assert.equal(roots.size,0);
  assert.equal(table,false);
});
test('a boot-time queue error keeps firewall protection and records inactive shaping',t=>{
  const o=fixture(t);
  o.shape=()=>{};
  update('init',null,o);
  update('device',{mac:a,blocked:true},o);
  update('device',{qos:{...line,rules:[]}},o);
  o.shape=()=>{throw Error('simulated missing kernel module');};
  o.install=p=>assert.match(p.input,/DROP/);
  const s=update('init',null,o);
  assert.ok(s.qos.enabled && !s.qosActive);
  assert.deepEqual(s.blocked,[a]);
});
