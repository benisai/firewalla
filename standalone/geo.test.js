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
  assert.equal(total(sets),612577);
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
      assert.match(input,/^add fw_build_[a-f0-9]+ [0-9a-f:.]+\/\d+/);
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
  assert.equal(uploads,2);
  // Simulate upgrading a live 2020 set without editing the rule itself.
  const legacy=geo.setName(rule,geo.legacy);
  const state=JSON.parse(fs.readFileSync(root+'policies.json'));
  delete state.geoVersion;
  delete state.geoData;
  fs.writeFileSync(root+'policies.json',JSON.stringify(state));
  active.delete(geo.setName(rule));
  active.add(legacy);
  fs.renameSync(root+'owned-'+geo.setName(rule),root+'owned-'+legacy);
  fail=true;
  assert.throws(()=>update('tick',null,options),/upload failed/);
  assert.deepEqual([...active],['unrelated',legacy]);
  fail=false;
  const applied=update('tick',null,options);
  assert.equal(applied.geoData.release,'2027-01');
  assert.deepEqual(applied.custom,state.custom);
  assert.deepEqual([...active],['unrelated',geo.setName(rule),geo.setName(rule,undefined,true)]);
  const prior=fs.readFileSync(root+'policies.json','utf8');
  const next={...rule,target:'MC'};
  fail=true;
  assert.throws(()=>edit(1,next),/upload failed/);
  fail=false;
  assert.throws(()=>edit(1,next,()=>{throw Error('iptables failed');}),/iptables failed/);
  assert.equal(fs.readFileSync(root+'policies.json','utf8'),prior);
  assert.deepEqual([...active],['unrelated',geo.setName(rule),geo.setName(rule,undefined,true)]);
  edit(1,null);
  assert.deepEqual([...active],['unrelated']);
  active.add(geo.setName(rule));
  assert.throws(()=>geography.prepare(new Set([geo.setName(rule)])),/already in use/);
});

test('geographic list edits preserve IDs, unrelated rules and scopes, and reject invalid batches',()=>{
  const groups={items:[{uid:'1',members:[mac]}]};
  const known=new Set([mac]);
  const state={revision:3,items:[{...region,uid:'1'},{...rule,uid:'2',disabled:true},{...rule,uid:'3',scope:'tag:1'}]};
  const edit={revision:3,scope:mac,geography:'country',targets:['AD','CA','US']};
  const apply=(input,request)=>custom.change(input,request,groups,known,validMac);
  const next=apply(state,edit);
  assert.deepEqual(next.items.map(r=>r.uid),['1','2','3','5','6']);
  assert.equal(next.items[1].disabled,false);
  assert.equal(state.items[1].disabled,true);
  assert.throws(()=>apply(next,edit));
  for (const bad of [{targets:['CA','ZZ']},{targets:['CA','CA']},{scope:'tag:99'},{geography:'ip'}])
    assert.throws(()=>apply(state,{...edit,...bad}));
  assert.deepEqual(apply(next,{...edit,revision:next.revision,targets:[]}).items,[state.items[0],state.items[2]]);
  const group=apply(state,{...edit,scope:'tag:1',geography:'region',targets:['asia']});
  assert.equal(group.items.at(-1).target,'asia');
  assert.equal(group.items.length,3);
});

test('firewall geography covers unknown clients after specific exceptions without denying all IPv6',()=>{
  const groups={items:[{uid:'1',members:[mac]}]};
  const edit={revision:0,scope:'firewall',geography:'country',targets:['US']};
  const state=custom.change(custom.empty,edit,groups,new Set(),validMac);
  const lines=custom.expand(state,groups,{},validMac);
  assert.deepEqual(lines,['-A FIREWALLA_POLICY -m set --match-set '+geo.setName(state.items[0])+' dst -j DROP']);
  assert.deepEqual(require('./ipv6').restricted({custom:state}),[]);
  assert.deepEqual(require('./ipv6').policies(lines.join('\n')),[]);
  const allow={...rule,action:'allow',target:'8.8.8.8',type:'ip'};
  const both={items:[...state.items,{...allow,scope:'tag:1'},allow]};
  assert.deepEqual(custom.expand(both,groups,{},validMac).map(l=>l.split(' ').at(-1)),['RETURN','RETURN','DROP']);
  assert.equal(custom.change(custom.empty,{revision:0,uid:null,value:{...allow,scope:'firewall'}},groups,null,validMac).items[0].scope,'firewall');
  const paused=custom.change(state,{revision:1,uids:['1'],operation:'disable'},groups,null,validMac);
  assert.deepEqual(custom.expand(paused,groups,{},validMac),[]);
});

test('country6 preserves 128-bit endpoints, truncation checks and region membership',()=>{
  const {eachNetwork6,number6}=require('../vendor_lib/geoip-lite/countryRecord');
  const row=Buffer.alloc(34);
  row.writeBigUInt64BE(0x2001000000000000n);
  row.writeBigUInt64BE(0xfffffffffffffffen,8);
  row.writeBigUInt64BE(0x2001000000000001n,16);
  row.writeBigUInt64BE(2n,24);
  row.write('AD',32);
  const got=[];
  eachNetwork6(row,(c,n,p)=>got.push([c,n,p]));
  assert.deepEqual(got,[['AD',number6('2001::ffff:ffff:ffff:fffe'),127],['AD',number6('2001:0:0:1::'),127],['AD',number6('2001:0:0:1::2'),128]]);
  assert.throws(()=>eachNetwork6(row.subarray(1),()=>{}));
  assert.throws(()=>eachNetwork6(Buffer.concat([row,row]),()=>{}));
  for (const ip of ['::','fe80::1','fd00::1','ff02::1','4000::']) assert.equal(geo.country(ip),null);
  const name=r=>geo.setName(r,undefined,true);
  const sets=geo.networks([name(rule),name(region)]);
  const europe=new Set(sets.get(name(region)));
  assert.ok(sets.get(name(rule)).length);
  for (const cidr of sets.get(name(rule))) {
    assert.ok(europe.has(cidr));
    assert.equal(geo.country(cidr.split('/')[0]),'AD');
  }
});
