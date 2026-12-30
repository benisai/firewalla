'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {tmpdir}=require('node:os');
const root=process.cwd()+'/standalone/';
const ids=require(root+'intrusion');
const {reader}=require(root+'zeek/flows');
const {update}=require(root+'policies');
const {observe}=require(root+'alerts');
const now=1700000000000,mac='02:00:00:00:00:01',sh='10.0.0.8',dh='8.8.8.8';
function temp(t) {
  const dir=fs.mkdtempSync(tmpdir()+'/intrusion.')+'/';
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function snapshot(attempts) {
  return {observedAt:now,zeek:{state:'running',interface:'lan'},interfaces:[{name:'lan',type:'lan',uuid:'one'}],
    devices:[{mac,intf:'one',ipv4:sh}],threatBatch:{checkedAt:now,interface:'lan',attempts}};
}
test('zero-payload failures produce a single scan notice without changing usage',t=>{
  const dir=temp(t);
  const records=Array.from({length:16},(_,i)=>({ts:now/1000-1,uid:'C'+i,proto:'tcp',conn_state:i===15?'SF':'REJ',
    'id.orig_h':sh,'id.resp_h':dh,'id.orig_p':1234,'id.resp_p':i+1,orig_l2_addr:mac,orig_bytes:0,resp_bytes:0}));
  fs.writeFileSync(dir+'conn.log',records.map(r=>JSON.stringify(r)).join('\n')+'\n');
  let clock=now;
  const capture=reader(dir,'lan',0,()=>clock);
  t.after(()=>capture.close());
  const {rows,attempts}=capture.poll();
  assert.equal(rows.length,0);
  assert.equal(attempts.length,15);
  const s=snapshot(attempts);
  s.scans=ids.detect(s,now);
  assert.equal(s.scans.length,1);
  const {events,state}=observe({},s,now);
  assert.equal(events[0]['p.noticeType'],'Scan::Port_Scan');
  assert.equal(observe(state,s,now).events.length,0);
  attempts[0].dp=2;
  assert.deepEqual(ids.detect(s,now),[]);
  clock+=121000;
  assert.deepEqual(capture.poll().attempts,[]);
});
test('address sweeps require fresh LAN evidence and a current MAC and IP',()=>{
  const s=snapshot(Array.from({length:25},(_,i)=>({ts:now/1000,mac,sh,dh:'8.8.8.'+(i+1),dp:22})));
  assert.equal(ids.detect(s,now)[0].port,22);
  assert.deepEqual(ids.detect(s,now+46000),[]);
  s.devices[0].ipv4='10.0.0.9';
  assert.deepEqual(ids.detect(s,now),[]);
  s.devices[0].ipv4=sh;
  s.interfaces[0].type='wan';
  assert.deepEqual(ids.detect(s,now),[]);
  s.interfaces[0].type='lan';
  s.threatBatch.attempts[0].dh='10.0.0.1';
  assert.deepEqual(ids.detect(s,now),[]);
});
test('timed prevention is opt-in, scoped, reversible and never persisted as a device pause',t=>{
  const config=temp(t),runtime=config+'run/';
  fs.mkdirSync(runtime);
  let rules;
  const opts={config,runtime,now,shape:()=>{},isolate:()=>{},install:p=>{rules=p.input;}};
  update('init',null,opts);
  const msg={revision:1,contain:[{mac,host:dh},{mac,port:22}]};
  assert.throws(()=>update('device',msg,opts));
  update('device',{intrusion:{mode:'prevent',revision:0}},opts);
  assert.throws(()=>update('device',{...msg,contain:[{mac,host:'10.0.0.1'}]},opts));
  assert.throws(()=>update('device',{...msg,revision:0},opts));
  assert.throws(()=>update('device',msg,{...opts,install:()=>{throw Error('failure');}}));
  assert.deepEqual(JSON.parse(fs.readFileSync(runtime+'policies.json')).containment,[]);
  update('device',msg,opts);
  assert.match(rules,/--datestop 2023-11-14T22:23:20/);
  assert.match(rules,/--ctstate NEW/);
  assert.match(rules,/--dport 22/);
  assert.match(rules,/--mac-source 02:00:00:00:00:01/);
  assert.match(rules,/-d 8\.8\.8\.8\/32/);
  assert.equal(fs.existsSync(config+'device-blocks.json'),false);
  assert.equal(update('device',msg,{...opts,now:now+1000}).containment[0].until,now+600000);
  update('tick',null,{...opts,now:now+601000});
  assert.doesNotMatch(rules,/--datestop/);
  update('device',msg,opts);
  update('device',{intrusion:{mode:'off',revision:1}},opts);
  assert.doesNotMatch(rules,/DROP/);
  assert.equal(update('init',null,opts).intrusion.mode,'off');
});
