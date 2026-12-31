'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const pbr=require('./policy-routing');
const [a,b,c]=['02:00:00:00:00:01','02:00:00:00:00:02','02:00:00:00:00:03'];
const lans=[{lan:'lan0',network:'10.10.0.0/24'},{vid:20,lan:'fwv20',network:'10.20.0.0/24'}];
const groups={items:[{uid:'1',members:[a,b]},{uid:'2',members:[a,b,c]}]};
const backup={name:'wan1',gateway:'10.0.2.1'};
const state={revision:0,rules:[{scope:'vlan:20',wan:'backup'},{scope:'tag:1',wan:'primary'},
  {scope:'tag:2',wan:'backup'},{scope:a,wan:'backup'}]};

test('routing scopes use known devices, groups, VLANs and immutable revisions',()=>{
  const update=input=>pbr.change(pbr.empty,input,groups,lans,new Set([a]));
  assert.equal(update(state).revision,1);
  for (const scope of [b,'vlan:0','vlan:33','tag:4','tag:1\n','x','01:00:00:00:00:00']) {
    assert.throws(()=>update({revision:0,rules:[{scope,wan:'primary'}]}));
  }
  assert.throws(()=>update({revision:1,rules:[]}));
  assert.throws(()=>update({revision:0,rules:[...state.rules,state.rules[0]]}));
  assert.throws(()=>update({revision:0,rules:[{scope:a,wan:'wan1'}]}));
  assert.throws(()=>update({...state,extra:true}));
  assert.throws(()=>pbr.render(state,groups,[{lan:'bad";drop',network:'192.168.0.0/24'}]));
});

test('device beats groups, first group wins, VLAN is last and only managed LAN traffic is classified',()=>{
  const text=pbr.render(state,groups,lans);
  const lines=text.split('\n').filter(l=>l.startsWith('add rule'));
  assert.equal(lines.length,6);
  assert.match(lines[0],/ct direction original iifname "lan0" ip saddr 10.10.0.0\/24 meta mark & 0x1ff == 0 jump fw_classify/);
  assert.match(lines[1],/iifname "fwv20" ip saddr 10.20.0.0\/24/);
  assert.ok(lines[2].endsWith(a+' } meta mark set meta mark | 0x1fe return'));
  assert.ok(lines[3].endsWith(b+' } return'));
  assert.ok(lines[4].includes(c+' } meta mark set'));
  assert.match(lines[5],/fw_classify iifname "fwv20" meta mark set/);
  assert.doesNotMatch(text,/wan1|accept$|drop|masquerade/m);
  const edited=pbr.render(state,{items:[{uid:'2',members:[b]}]},[lans[0]]);
  assert.ok(edited.includes(b+' } meta mark set'));
  assert.ok(!edited.includes(c) && !edited.includes('fwv20'));
});

test('FireRouter argv preserves more specific routes before marked internet traffic',()=>{
  const [route,local,wan]=pbr.layout(backup);
  assert.deepEqual(route,['route','default','via',backup.gateway,'dev','wan1','table','30802','proto','196']);
  assert.deepEqual(local,['rule','from','all','fwmark','0x1fe/0x1ff','lookup','main','priority','30801','suppress_prefixlength','0']);
  assert.deepEqual(wan.slice(-4),['lookup','30802','priority','30802']);
  assert.throws(()=>pbr.layout({...backup,gateway:'invalid'}));
});

test('loss, recovery, removal, foreign table refusal and failed rule validation',t=>{
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/pbr-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let present=false,fail=false;
  const calls=[];
  const manager=pbr.manager({route:()=>calls.push('route'),reset:()=>calls.push('reset')},(args,input)=>{
    if (args[0]==='-j') return JSON.stringify({nftables:present?[{table:{family:'ip',name:'firewalla_pbr'}}]:[]});
    if (args[0]==='-c') {
      if (fail && input.includes('create table')) throw Error('invalid');
      return;
    }
    present=input.includes('create table');
    calls.push(present?'mark':'remove');
  },dir+'/owner');
  const apply=link=>manager.apply(state,groups,lans,link);
  apply(backup); apply(backup); apply(null);
  assert.deepEqual(calls,['route','mark','route','remove','reset']);
  apply(backup);
  manager.apply(pbr.empty,groups,lans,backup);
  assert.equal(present,false);
  present=true;
  assert.throws(()=>apply(backup),/in use/);
  assert.equal(present,true);
  present=false;fail=true;
  assert.throws(()=>apply(backup),/invalid/);
  assert.equal(calls.at(-1),'reset');
});

test('audit requires both masked lookups, the selected gateway and classification chains',()=>{
  const status={...backup,routingPolicy:{revision:0,available:true}};
  const rules='30801:\tfrom all fwmark 0x1fe/0x1ff lookup main suppress_prefixlength 0\n30802: from all fwmark 0x1fe/0x1ff lookup 30802';
  const calls=[];
  const run=(cmd,...args)=>{
    if (cmd==='nft') return calls.push(args.at(-1));
    return args.includes('rule')?rules:JSON.stringify([{dst:'default',dev:backup.name,gateway:backup.gateway}]);
  };
  pbr.audit(state,status,run);
  assert.deepEqual(calls,['fw_route_in','fw_classify']);
  assert.throws(()=>pbr.audit(state,status,()=>rules.replace('0x1fe','0xff')),/lookup/);
  assert.throws(()=>pbr.audit(state,{...status,name:'wan0'},run),/gateway/);
  assert.throws(()=>pbr.audit({...state,revision:1},status,run),/pending/);
});
