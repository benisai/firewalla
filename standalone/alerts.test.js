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

test('timeline preserves detection context and filters without changing the inbox',t=>{
  const db=openAlerts(':memory:');
  t.after(()=>db.close());
  const s=sample(),now=s.observedAt;
  Object.assign(s.interfaces[0],{name:'fwv42',uuid:'guest'});
  Object.assign(s.devices[0],{intf:'guest',ipv4:'10.0.0.2'});
  db.collect(s,now);
  s.scans=[{mac,src:'10.0.0.2',host:'192.0.2.1',count:18}];
  s.containment=[{...s.scans[0],until:now+600000}];
  s.policies.auto.pending.push(mac);
  db.collect(s,now);
  db.collect(s,now);
  const filtered=db.timeline({priority:'high',q:'FWV42'},now);
  assert.deepEqual(filtered.counts,{info:0,review:1,high:1});
  assert.equal(filtered.events.length,1);
  assert.equal(filtered.events[0]['p.ips.until'],now+600000);
  assert.equal(db.timeline({kind:'intrusion',q:'192.0.2.1'},now).events.length,1);
  assert.equal(db.timeline({kind:'access'},now).events[0].title,'Approval required');
  assert.equal(db.list().some(a=>a.read),false);
  assert.equal(db.timeline({hours:'1'},now+3601000).events.length,0);
  assert.equal(db.timeline({hours:'720'},now+31*86400000).events.length,0);
});

test('timeline imports legacy alarms once, pages same-time events and outlives inbox eviction',t=>{
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/timeline-'),file=dir+'/alerts.sqlite';
  const s=sample(),now=s.observedAt;
  const old=new (require('node:sqlite').DatabaseSync)(file);
  old.exec('CREATE TABLE alerts(id INTEGER PRIMARY KEY AUTOINCREMENT,event TEXT,seen INTEGER DEFAULT 0)');
  const put=old.prepare('INSERT INTO alerts(event) VALUES (?)');
  for (const type of ['ALARM_INTEL','ALARM_OVER_DATA_PLAN_USAGE'])
    put.run(JSON.stringify({type,timestamp:now/1000,title:'Legacy','p.severity':'major'}));
  old.close();
  let db=openAlerts(file);
  db.collect(s,now);
  db.close();
  db=openAlerts(file);
  t.after(()=>{db.close();fs.rmSync(dir,{recursive:true});});
  s.devices=Array.from({length:520},(_,i)=>({mac:'02:00:00:01:'+i.toString(16).padStart(4,'0').match(/../g).join(':')}));
  db.collect(s,now);
  assert.equal(db.list().length,500);
  assert.equal(db.timeline({kind:'protect'},now).events.length,1);
  const ids=[];
  let before='';
  do {
    const page=db.timeline({before},now);
    assert.ok(page.events.length<=25);
    ids.push(...page.events.map(a=>a.aid));
    before=page.next;
  } while (before);
  assert.equal(ids.length,521);
  assert.equal(new Set(ids).size,521);
  assert.equal(ids.at(-1),1);
});

test('timeline bounds bursts to 10000 events and expires old rows on a quiet poll',t=>{
  const db=openAlerts(':memory:');
  t.after(()=>db.close());
  const s=sample(),now=s.observedAt;
  db.collect(s,now);
  for (let batch=0;batch<21;batch++) {
    s.devices=Array.from({length:500},(_,i)=>({mac:'02:00:00:01:'+(batch*500+i).toString(16)
      .padStart(4,'0').match(/../g).join(':')}));
    db.collect(s,now);
  }
  assert.equal(db.timeline({},now).counts.info,10000);
  assert.equal(db.list().length,500);
  s.observedAt+=31*86400000;
  db.collect(s,s.observedAt);
  assert.equal(db.timeline({},now).counts.info,0);
});
