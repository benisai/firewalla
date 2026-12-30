'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {openAlerts}=require(process.cwd()+'/standalone/alerts');
const mac='02:00:00:00:00:01';
function sample() {
  return {interfaces:[{type:'lan',subnet:'10.0.0.0/24'}],devices:[{mac}],observedAt:Date.now(),
    policies:{blocked:[],quarantined:[],auto:{pending:[]}},zeek:{state:'running'}};
}

test('quiet initial inventory, persistent read state and one notification per transition',t=>{
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/alarms-');
  let inbox=openAlerts(dir+'/alerts.sqlite');
  t.after(()=>{inbox.close();fs.rmSync(dir,{recursive:true});});
  const s=sample();
  inbox.collect(s);
  assert.equal(inbox.list().length,0);
  s.policies.auto.pending.push(mac);
  inbox.collect(s);
  inbox.collect(s);
  assert.equal(inbox.list()[0].title,'Approval required');
  inbox.mark(1,false);
  inbox.close();
  inbox=openAlerts(dir+'/alerts.sqlite');
  inbox.collect(s);
  assert.equal(inbox.list().length,1);
  assert.equal(inbox.list()[0].read,true);
  inbox.collect({...s,policies:null});
  s.policies.auto.pending=[];
  s.policies.blocked.push(mac);
  inbox.collect(s);
  inbox.mark(2,true);
  assert.deepEqual(inbox.list().map(a=>a.read),[false,true,true]);
  assert.equal(inbox.list()[1].title,'Quarantine lifted');
  s.policies.quarantined.push(mac);
  s.policies.blocked=[];
  inbox.collect(s);
  assert.deepEqual(inbox.list().slice(0,2).map(a=>a.title),['Internet unblocked','Device quarantined']);
});

test('sustained monitoring failures and recoveries only',t=>{
  const inbox=openAlerts(':memory:');
  t.after(()=>inbox.close());
  const s=sample();
  inbox.collect(s);
  inbox.collect(null);
  inbox.collect(s);
  assert.equal(inbox.list().length,0);
  for(let i=0;i<5;i++) inbox.collect(null);
  for(let i=0;i<5;i++) inbox.collect({...s,zeek:null});
  inbox.collect(s);
  assert.deepEqual(inbox.list().map(a=>a.type),['LOCAL_RECOVERY','LOCAL_OUTAGE','LOCAL_RECOVERY','LOCAL_OUTAGE']);
});

test('bounded history and no repeat on reappearance',t=>{
  const inbox=openAlerts(':memory:');
  t.after(()=>inbox.close());
  const s=sample();
  inbox.collect(s);
  s.devices=Array.from({length:502},(_,i)=>({mac:'02:00:00:01:'+i.toString(16).padStart(4,'0').match(/../g).join(':')}));
  inbox.collect(s);
  inbox.collect({...s,devices:[]});
  inbox.collect(s);
  assert.equal(inbox.list().length,500);
  assert.equal(inbox.list()[0]['p.device.mac'],s.devices.at(-1).mac);
});
