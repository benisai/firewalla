'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {tmpdir}=require('node:os');
const base=process.cwd()+'/standalone/';
const {trace,read}=require(base+'diagnostics');
const {update}=require(base+'policies');
const rules=require(base+'custom-rules');
const mac='02:00:00:00:00:01',ip='8.8.8.8';
const q={mac,ip,protocol:'tcp',port:443};
const rule={scope:mac,type:'ip',target:'8.8.8.0/24',protocol:'tcp',port:'440-443',disabled:false,action:'block'};
const groups={items:[{uid:'1',members:[mac],name:'Home'}]};
const custom={revision:4,items:[{...rule,uid:'1',scope:'tag:1',action:'allow'},{...rule,uid:'2'}]};
function temp(t) {
  const config=fs.mkdtempSync(tmpdir()+'/diagnostics.')+'/',runtime=config+'run/';
  t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
  fs.mkdirSync(runtime);
  return {config,runtime,shape:()=>{},isolate:()=>{},install:()=>{}};
}
test('trace matches compiler priority, range endpoints and device before group',()=>{
  const state={groups,custom};
  const r=trace(q,state,[]);
  assert.equal(r.decision,'block');
  assert.deepEqual(r.matches.map(m=>m.action),['block','allow']);
  assert.match(r.matches[1].source,/Home/);
  assert.match(rules.expand(custom,groups,{},()=>true)[0],/DROP/);
  assert.equal(trace({...q,port:444},state,[]).decision,'pass');
  assert.equal(trace({...q,protocol:'udp'},state,[]).decision,'pass');
  assert.equal(trace({...q,ip:'8.8.9.0'},state,[]).decision,'pass');
  const manual=[{type:'net',target:'8.0.0.0/8',action:'block'},{type:'ip',target:ip,action:'allow',scope:[mac]}];
  assert.equal(trace(q,state,manual).matches[0].source,'Administrator #2');
  assert.equal(trace(q,{...state,scheduled:{[mac]:'Bedtime'}},manual).decision,'block');
  assert.equal(trace(q,{...state,auto:{enabled:true,approved:[]}},manual).matches[0].source,'Automatic quarantine');
});
test('trace covers stale DNS, geographic matches, timed holds and threat addresses',()=>{
  const state={addresses:{'example.test':{ips:[ip],stale:true}},custom:{revision:2,items:[
    {...rule,type:'domain',target:'example.test',action:'allow',uid:'1'},
    {...rule,type:'country',protocol:'any',port:'',target:'US',uid:'2'}]}};
  const result=trace(q,state,[]);
  assert.equal(result.notes.length,1);
  assert.equal(result.matches[0].detail,'US any');
  state.custom.items[1].scope='firewall';
  assert.equal(trace(q,state,[]).matches[0].source,'Rule #2 · Firewall');
  state.protect={mode:'block',targets:[ip]};
  state.containment=[{mac,host:ip,until:100}];
  assert.equal(trace(q,state,[],99).matches[0].source,'Intrusion prevention');
  assert.equal(trace(q,state,[],101).matches[0].source,'Active Protect');
});
test('bulk edits apply once, reject stale or incomplete selections and leave diagnostics read-only',t=>{
  const opts=temp(t);
  update('init',null,opts);
  for (let revision=0;revision<2;revision++)
    update('device',{rule:{revision,uid:null,value:{...rule,port:revision?'443':'440-443'}}},opts);
  const query=()=>read(q,opts.config,opts.runtime);
  const before=fs.readFileSync(opts.runtime+'policies.json','utf8');
  assert.equal(query().matches.length,2);
  assert.equal(fs.readFileSync(opts.runtime+'policies.json','utf8'),before);
  const bulk={revision:2,uids:['1','2'],operation:'disable'};
  for (const invalid of [{revision:1},{uids:['1','3']},{uids:['1','1']},{operation:'replace'}])
    assert.throws(()=>update('device',{rule:{...bulk,...invalid}},opts));
  let count=0;
  const state=update('device',{rule:bulk},{...opts,install:()=>{count++;}});
  assert.equal(state.custom.revision,3);
  assert.equal(count,1);
  assert.equal(query().decision,'pass');
  update('device',{rule:{...bulk,operation:'enable',revision:3}},opts);
  assert.equal(query().decision,'block');
  update('device',{rule:{...bulk,operation:'delete',revision:4}},opts);
  assert.equal(query().decision,'pass');
  fs.writeFileSync(opts.config+'policies.json',JSON.stringify([{type:'mac',action:'allow',target:mac}]));
  assert.deepEqual(query(),{mismatch:true});
});

test('IPv6 diagnostics use the applied release, direction, scope and port rules',()=>{
  const data=rules.geo.info();
  const geo={...rule,uid:'1',type:'country',scope:'firewall',target:'US',protocol:'any',port:'',direction:'inbound'};
  const state={geoData:data,groups,custom:{revision:2,items:[geo,{...rule,uid:'2'}]}};
  const dest={...q,ip:'2001:4860:4860::8888'};
  const incoming={ip:dest.ip,mac:'firewall'};
  assert.equal(trace(dest,state,[]).decision,'pass');
  assert.equal(trace(incoming,state,[]).decision,'block');
  geo.direction='bidirection';
  geo.scope='tag:1';
  assert.equal(trace(incoming,state,[]).decision,'pass');
  assert.equal(trace(dest,state,[]).decision,'block');
  assert.equal(trace({...dest,ip:'fd00::1234'},state,[]).decision,'pass');
  assert.throws(()=>trace({...dest,ip:'fe80::1%en0'},state,[]));
  assert.throws(()=>trace({...q,mac:'firewall'},state,[]));
  state.custom.items.push({...rule,type:'port',uid:'3',target:'',action:'allow'});
  assert.equal(trace(dest,state,[]).decision,'allow');
  assert.equal(trace({...dest,port:80},state,[]).decision,'block');
  assert.throws(()=>trace(dest,{...state,geoData:{...data,digest6:'bad'}},[]),/verified/);
});
