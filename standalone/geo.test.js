'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const geo=require(process.cwd()+'/standalone/geo');
const {eachNetwork4}=require(process.cwd()+'/vendor_lib/geoip-lite/countryRecord');
const {update,validMac}=require(process.cwd()+'/standalone/policies');
const custom=require(process.cwd()+'/standalone/custom-rules');
const mac='02:00:00:00:00:01';
const rule={scope:mac,type:'country',target:'AD',disabled:false,protocol:'any',port:'',action:'block'};
const region={...rule,scope:'tag:1',type:'region',target:'europe'};

test('all country ranges have exactly one region and preserve gaps and unsigned boundaries',()=>{
  const codes=Object.keys(geo.catalog.countries);
  const sets=codes.map(target=>geo.setName({...rule,target}));
  const regions=Object.keys(geo.catalog.regions).map(target=>geo.setName({...region,target}));
  const rows=geo.networks([...sets,...regions]);
  assert.equal(rows.size,257);
  const total=names=>names.reduce((count,key)=>count+rows.get(key).length,0);
  assert.equal(total(sets),324766);
  assert.equal(total(regions),total(sets));
  assert.ok(rows.get(geo.setName(region)).includes(rows.get(geo.setName(rule))[0]));
  const b=Buffer.alloc(10);
  b.writeUInt32BE(0x80000001);b.writeUInt32BE(0x80000006,4);b.write('US',8);
  const actual=[];
  eachNetwork4(b,(c,n,p)=>actual.push([c,n-0x80000000,p]));
  assert.deepEqual(actual,[['US',1,32],['US',2,31],['US',4,31],['US',6,32]]);
  assert.throws(()=>eachNetwork4(Buffer.concat([b,b]),()=>{}));
  assert.throws(()=>eachNetwork4(b.subarray(1),()=>{}));
});
test('specific device allow precedes a regional group block and inactive rules allocate nothing',()=>{
  const permit={...rule,type:'ip',target:'192.0.2.1',action:'allow'};
  const groups={items:[{uid:'1',members:[mac]}]};
  const rules={items:[region,permit,{...rule,disabled:true}]};
  const lines=custom.expand(rules,groups,{},validMac);
  assert.equal(lines.length,2);
  assert.match(lines[0],/RETURN$/);
  assert.ok(lines[1].endsWith('--mac-source '+mac+' -m set --match-set '+geo.setName(region)+' dst -j DROP'));
  assert.deepEqual([...geo.required(rules,groups)],[geo.setName(region)]);
  assert.equal(geo.required(rules,{items:[]}).size,0);
  for (const bad of [{action:'allow'},{port:'53'},{protocol:'udp'},{target:'ZZ'},{target:'__proto__'}])
    assert.throws(()=>custom.expand({items:[{...rule,...bad}]},groups,{},validMac));
});
test('install once, preserve old sets on failed replacement, remove after last rule',t=>{
  const root=fs.mkdtempSync(os.tmpdir()+'/country-')+'/';
  t.after(()=>fs.rmSync(root,{recursive:true}));
  const active=new Set(['unrelated']);
  let uploads=0,fail=false;
  function run([command,name,dest],input) {
    if (command==='list') return [...active].join('\n');
    if (command==='restore') {
      uploads++;
      assert.match(input,/^add fw_build_[a-f0-9]+ [0-9.]+\/\d+/);
      if (fail) throw Error('upload failed');
    }
    if (command==='create') active.add(name);
    if (command==='rename') {active.delete(name);active.add(dest);}
    if (command==='destroy') active.delete(name);
  }
  const geography=geo.manager(root,run);
  const options={runtime:root,config:root+'cfg/',geography,install:()=>{},isolate:()=>{},shape:()=>{}};
  fs.mkdirSync(options.config);
  update('init',null,options);
  const edit=(revision,value,install=()=>{})=>update('device',{rule:{revision,uid:revision?'1':null,value}},{...options,install});
  edit(0,rule);
  update('init',null,options);
  assert.equal(uploads,1);
  const prior=fs.readFileSync(root+'policies.json','utf8');
  const next={...rule,target:'MC'};
  fail=true;
  assert.throws(()=>edit(1,next),/upload failed/);
  fail=false;
  assert.throws(()=>edit(1,next,()=>{throw Error('iptables failed');}),/iptables failed/);
  assert.equal(fs.readFileSync(root+'policies.json','utf8'),prior);
  assert.deepEqual([...active],['unrelated',geo.setName(rule)]);
  edit(1,null);
  assert.deepEqual([...active],['unrelated']);
  active.add(geo.setName(rule));
  assert.throws(()=>geography.prepare(new Set([geo.setName(rule)])),/already in use/);
});
