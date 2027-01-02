'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const custom=require('./custom-rules');
const v6=require('./ipv6');
const {trace}=require('./diagnostics');
const {validMac,update}=require('./policies');
const {identity,instrument}=require('./rule-stats');
const {resolve6WithTimeout}=require('../net2/DomainLookup');
const mac='02:00:00:00:00:01',other='02:00:00:00:00:02',ip='2001:db8::1';
const groups={items:[{uid:'1',members:[mac,other],name:'Lab'}]};
const rule={uid:'1',scope:'tag:1',type:'ip',target:'2001:db8::/64',disabled:false,action:'block',protocol:'tcp',port:'443'};
const domain={...rule,scope:mac,target:'www.example.com',type:'domain'};
const state=(items,addresses={})=>({custom:{revision:1,items},groups,addresses,geoData:custom.geo.info()});
const check=(s,addr=ip,device=mac,port=443)=>trace({mac:device,ip:addr,protocol:'tcp',port},s,[]).decision;
const render=s=>v6.policies(custom.expand(s.custom,s.groups,s.addresses,validMac,true).join('\n'),s);

test('IPv6 prefixes, device exceptions and port rules compile once in original order',()=>{
  const allow={...rule,uid:'2',scope:mac,action:'allow',target:'2001:0db8::1'};
  const port={...rule,uid:'3',type:'port',target:'',port:'8080',protocol:'any'};
  const s=state([rule,allow,port]),lines=render(s);
  const v4=custom.expand(s.custom,groups,{},validMac,true).join('\n');
  assert.doesNotMatch(v4,/2001:/);
  assert.equal(lines.length,7);
  assert.match(lines[0],/2001:0db8::1\/128 .*RETURN$/);
  assert.ok(lines[0].includes('ow_'+identity(allow)));
  assert.deepEqual(v6.policies(instrument(v4,true),s),lines);
  assert.equal(check(s),'allow');
  assert.equal(check(s,ip,other),'block');
  assert.equal(check(s,'2001:db8::ffff:ffff:ffff:ffff'),'block');
  assert.equal(check(s,'2001:db8:0:1::'),'pass');
  assert.equal(check(s,ip,other,80),'pass');
  assert.equal(check(s,'192.0.2.1'),'pass');
  for (const target of ['2001:db8::1/64','2001::/129','::/00','x::','fe80::1%eth0','::1\nCOMMIT'])
    assert.throws(()=>render(state([{...rule,target}])),/Invalid/);
});
test('AAAA failures keep stale blocks, never stale exceptions, and first failure guards only the blocked client',async()=>{
  const items=[domain,{...domain,action:'allow',uid:'2'}],s=state(items);
  const refresh=ips6=>{s.addresses=custom.refresh(s.custom,s.addresses,()=>({[domain.target]:{ips:['192.0.2.3'],ips6}}),1);};
  const fail=await resolve6WithTimeout(()=>new Promise(()=>{}),'host.example',5);
  assert.equal(fail,null);
  refresh(fail);
  assert.equal(v6.restricted(s).length,1);
  assert.equal(check(s,ip,other),'pass');
  const empty=await resolve6WithTimeout(async()=>{throw Object.assign(Error(),{code:'ENODATA'});},domain.target,50);
  assert.deepEqual(empty,[]);
  refresh(empty);
  assert.deepEqual(v6.restricted(s),[]);
  assert.equal(check(s),'pass');
  refresh([ip,'2001:0db8::0001']);
  assert.equal(render(s).length,2);
  assert.equal(check(s),'allow');
  refresh(fail);
  assert.equal(check(s),'block');
  assert.equal(check(s,'2001:db8::2'),'pass');
  assert.equal(check(s,'192.0.2.3'),'allow');
  assert.equal(render(s).length,1);
  refresh(['2001:db8::2']);
  assert.equal(check(s),'pass');
  assert.equal(check(s,'2001:db8::2'),'allow');
});
test('application and category rules resolve public AAAA for original seeds and learned hosts',()=>{
  for (const type of ['app','category']) {
    const app={...rule,type,target:type==='app'?'youtube':'av',protocol:'any',port:''};
    const s=state([app]),now=1800000000000;
    s.addresses=custom.refresh(s.custom,{},names=>{
      assert.ok(names.includes('a.googlevideo.com'));
      return Object.fromEntries(names.map(h=>[h,{ips:[],ips6:h==='a.googlevideo.com'?
        ['2606:4700:4700::1111','fd00::1','fe80::1','::1','2001:db8::1']:[]}]));
    },now,groups,[{host:'a.googlevideo.com',smac:mac,ts:now/1000-1,du:1}]);
    assert.deepEqual(v6.restricted(s),[]);
    assert.equal(render(s).length,2);
    assert.equal(custom.apps.describe(s.custom,s.addresses)['1'].v6,1);
    assert.equal(check(s,'2606:4700:4700::1111'),'block');
    assert.equal(check(s,'2606:4700:4700::1112'),'pass');
    assert.equal(check(s,'fd00::1'),'pass');
  }
});
test('AAAA-only updates trigger policy replacement and failed updates retain the prior snapshot',t=>{
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/rules6-')+'/';
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let addr=ip,calls=0;
  fs.mkdirSync(dir+'cfg');
  const o={config:dir+'cfg/',runtime:dir,install:()=>{calls++;},shape:()=>{},isolate:()=>{},
    lookup:()=>({[domain.target]:{ips:['192.0.2.1'],ips6:[addr]}})};
  update('init',null,o);
  const {uid,...value}=domain;
  update('device',{rule:{revision:0,uid:null,value}},o);
  const before=calls;
  addr='2001:db8::2';
  const s=update('tick',null,o);
  assert.equal(calls,before+1);
  assert.equal(check(s,addr),'block');
  addr='2001:db8::3';
  assert.throws(()=>update('tick',null,{...o,install:()=>{throw Error('failed');}}),/failed/);
  assert.equal(check(JSON.parse(fs.readFileSync(dir+'policies.json')),addr),'pass');
});
