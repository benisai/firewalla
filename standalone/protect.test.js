'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {tmpdir}=require('node:os');
const intel=require(process.cwd()+'/standalone/protect');
const {update}=require(process.cwd()+'/standalone/policies');
const {observe}=require(process.cwd()+'/standalone/alerts');
const now=1700000000000, mac='02:00:00:00:00:01',ip='10.0.0.10';
const policy={revision:0,mode:'block',targets:['example.test','8.8.8.8']};

test('reject private, malformed, oversized and stale threat edits',()=>{
  for (const entry of ['192.168.1.1','::1','localhost','x.lan','-j DROP','x.test\n','*.example.test',null])
    assert.throws(()=>intel.check({...policy,targets:[entry]}));
  assert.throws(()=>intel.check({...policy,targets:Array.from({length:33},(_,i)=>i+'.test')}));
  assert.throws(()=>intel.change({...policy,revision:1},policy));
});

test('local blocking, reboot, DNS outage, atomic failure and monitor transition',t=>{
  const config=fs.mkdtempSync(tmpdir()+'/intel.')+'/',runtime=config+'run/';
  fs.mkdirSync(runtime);
  t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
  let rules;
  const opts={config,runtime,now,install:p=>{rules=p.input;},isolate:()=>{},shape:()=>{},
    lookup:()=>({'example.test':['9.9.9.9','10.0.0.2']})};
  update('init',null,opts);
  const state=update('device',{protect:policy},opts);
  assert.match(rules,/9\.9\.9\.9\/32 -j DROP/);
  assert.match(rules,/8\.8\.8\.8\/32 -j DROP/);
  assert.doesNotMatch(rules,/10\.0\.0\.2/);
  opts.lookup=()=>({});
  update('init',null,opts);
  assert.equal(update('tick',null,opts).threatMaps['example.test'].stale,true);
  assert.match(rules,/9\.9\.9\.9/);
  const edit={protect:{...state.protect,mode:'monitor'}};
  assert.throws(()=>update('device',edit,{...opts,install:()=>{throw Error('failed');}}),/failed/);
  update('device',edit,opts);
  assert.doesNotMatch(rules,/DROP/);
});

test('LAN evidence, suffix boundaries, DNS bursts and persisted alert suppression',()=>{
  const row={ts:now/1000,sh:ip,smac:mac,dh:'1.1.1.1',host:'sub.example.test',dp:443};
  const snapshot={observedAt:now,policies:{protect:policy},devices:[{mac,ipv4:ip}],
    threatBatch:{checkedAt:now,rows:[row,{...row,host:'notexample.test'},{...row,host:null,dh:'8.8.8.8'},
      {...row,sh:'10.0.0.2',host:'other.example.test'},{...row,ts:1,host:'old.example.test'}],
      negatives:Array.from({length:30},(_,i)=>({ts:row.ts,mac,src:ip,domain:i+'.test'}))}};
  const {events,state}=observe({},snapshot,now);
  assert.equal(events.length,3);
  assert.equal(events[0]['p.dest.readableName'],'https://sub.example.test');
  assert.equal(events[1]['p.dest.ip'],'8.8.8.8');
  assert.equal(events[2]['p.dns.failed'],30);
  assert.equal(observe(JSON.parse(JSON.stringify(state)),snapshot,now).events.length,0);
  snapshot.policies.protect={...policy,mode:'off'};
  assert.equal(observe({},snapshot,now).events.length,0);
});

test('managed list refreshes without editing local targets and expires on schedule',t=>{
  const config=fs.mkdtempSync(tmpdir()+'/feed-')+'/',runtime=config+'run/';
  t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
  fs.mkdirSync(runtime);
  fs.mkdirSync(config+'adblock');
  const write=(path,obj)=>fs.writeFileSync(config+path,JSON.stringify(obj));
  write('adblock/ipsum.enabled',true);
  write('adblock/ipsum.json',{at:now,ips:['9.9.9.9']});
  const protect={...policy,targets:['8.8.8.8']};
  write('protect.json',{protect});
  let rules;
  const opts={config,runtime,now,install:p=>{rules=p.input;},isolate:()=>{},shape:()=>{},lookup:()=>({})};
  assert.deepEqual(update('init',null,opts).protect,protect);
  assert.match(rules,/9\.9\.9\.9/);
  const result=update('tick',null,{...opts,now:now+72*3600000});
  assert.deepEqual(result.ipsum,[]);
  assert.doesNotMatch(rules,/9\.9\.9\.9/);
  assert.match(rules,/8\.8\.8\.8/);
  write('adblock/ipsum.json',{at:now,ips:['127.0.0.1']});
  assert.deepEqual(intel.feed(config,now),[]);
  write('adblock/ipsum.json',{at:now,ips:['9.9.9.9']});
  update('tick',null,opts);
  assert.match(rules,/9\.9\.9\.9/);
  update('device',{protect:{...protect,mode:'off'}},opts);
  assert.doesNotMatch(rules,/9\.9\.9\.9/);
});

test('threat subscriptions migrate IPsum, schedule independent downloads and expire failures',async t=>{
  const folder=fs.mkdtempSync(tmpdir()+'/feeds-')+'/';
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const root=folder+'adblock/';
  fs.mkdirSync(root);
  fs.writeFileSync(root+'ipsum.enabled','true');
  fs.writeFileSync(root+'ipsum.json',JSON.stringify({at:Date.now(),ips:['9.9.9.9']}));
  const feeds=require(process.cwd()+'/standalone/subscriptions');
  const calls=[];
  let response='1.1.1.1\n9.9.9.9 # duplicate';
  const manager=feeds.threatManager(root,async url=>{calls.push(url);return response;});
  await manager.run();
  assert.equal(fs.existsSync(root+'ipsum.enabled'),false);
  assert.equal(manager.status().subscriptions[0].interval,'daily');
  const url='https://example.org/ips';
  const add={action:'subscribe',name:'custom',url,interval:'hourly'};
  await manager.run({...add,interval:'minute'});
  await manager.run({...add,url:'http://example.org/'});
  assert.equal(calls.length,0);
  await manager.run(add);
  const [legacy,{id}]=manager.status().subscriptions;
  assert.deepEqual(intel.feed(folder,Date.now()),['1.1.1.1','9.9.9.9']);
  await manager.run();
  assert.deepEqual(calls,[url]);
  const items=feeds.read(root+'protect');
  for (const item of items) item.updated-=3600001;
  await feeds.save(root+'protect',items);
  response='127.0.0.1';
  await manager.run();
  await manager.run();
  assert.deepEqual(calls,[url,url]);
  assert.ok(manager.status().subscriptions[1].failed);
  assert.equal(intel.feed(folder,Date.now()).length,2);
  assert.deepEqual(intel.feed(folder,Date.now()+72*3600000),[]);
  await manager.run({action:'pause',id});
  assert.deepEqual(intel.feed(folder,Date.now()),['9.9.9.9']);
  await manager.run({action:'interval',id,interval:'daily'});
  response='8.8.8.8';
  await manager.run({action:'resume',id});
  assert.equal(manager.status().subscriptions[1].interval,'daily');
  assert.deepEqual(intel.feed(folder,Date.now()),['8.8.8.8','9.9.9.9']);
  response=Array.from({length:512},(_,i)=>'8.1.'+(i>>8)+'.'+(i%256)).join('\n');
  await manager.run({action:'refresh',id});
  assert.ok(manager.status().lastError);
  assert.deepEqual(intel.feed(folder,Date.now()),['8.8.8.8','9.9.9.9']);
  for (const item of [legacy,{id}]) await manager.run({action:'unsubscribe',id:item.id});
  assert.equal(intel.feed(folder,Date.now()),null);
  assert.equal(feeds.read(root).length,0);
});
