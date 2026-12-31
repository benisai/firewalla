'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {check,change}=require('./vlans');
const {rules,edit}=require('./segments');
const {transaction}=require('./routed-lan');
const parent='enp5s0',main={lan:parent,network:'10.10.0.0/24'};
const vlan=vid=>({vid,name:'LAN '+vid,enabled:true,ipv4:{
  gateway:'10.'+vid+'.0.1',from:'10.'+vid+'.0.100',to:'10.'+vid+'.0.249'}});
const base={revision:1,parent,items:[vlan(20),vlan(30)]};
const allow={from:20,to:30,protocol:'tcp',port:443};
const update=(state,patch)=>change(state,{parent,revision:state.revision,...patch});
const open=update(base,{grant:allow});

test('legacy networks default to isolation, grants are directional and scoped to both interfaces and subnets',()=>{
  assert.deepEqual(rules(base,main),[]);
  const filter=rules(open,main);
  const [policy,forward,reply]=filter.map(r=>r.join(' '));
  assert.equal(policy,forward.replace('-j ACCEPT','-j FIREWALLA_POLICY'));
  assert.equal(forward,'FIREWALLA_FWD -s 10.20.0.0/24 -d 10.30.0.0/24 -i fwv20 -o fwv30 -p tcp -m tcp --dport 443 -m conntrack --ctstate NEW,ESTABLISHED --ctdir ORIGINAL -j ACCEPT');
  assert.equal(reply,'FIREWALLA_FWD -s 10.30.0.0/24 -d 10.20.0.0/24 -i fwv30 -o fwv20 -p tcp -m tcp --sport 443 -m conntrack --ctstate ESTABLISHED --ctdir REPLY -j ACCEPT');
  const input=transaction({filter},true);
  assert.ok(input.indexOf(reply.slice(14))<input.indexOf(policy.slice(14)));
  for (const row of filter) assert.ok(transaction({filter},false).includes('-D '+row.join(' ')+'\n'));
  assert.deepEqual(rules(update(open,{revoke:0}),main),[]);
});

test('only ready pairs open, main LAN and reverse grants are independent',()=>{
  const state=update(open,{grant:{from:0,to:20,protocol:'icmp',port:null}});
  const live=id=>id===20;
  const filter=rules(state,main,live).map(r=>r.join(' '));
  assert.equal(filter.length,3);
  assert.match(filter[1],/-i enp5s0 -o fwv20 .*--icmp-type 8 /);
  assert.match(filter[2],/--icmp-type 0 /);
  assert.equal(rules(state,main).length,6);
  const reverse=update(state,{grant:{from:30,to:20,protocol:'all',port:null}});
  assert.equal(rules(reverse,main).length,9);
  assert.doesNotMatch(rules(reverse,main).at(-1).join(' '),/NEW| -p /);
  const udp=update(base,{grant:{...allow,protocol:'udp',to:0,port:53}});
  assert.match(rules(udp,main)[1].join(' '),/-o enp5s0 -p udp -m udp --dport 53/);
});

test('reject stale, ambiguous, duplicate and untrusted access edits',()=>{
  for (const patch of [{from:30},{from:1},{to:'0'},{to:-1},{port:0},{port:65536},{port:'443'},
    {port:null},{protocol:'icmp'},{protocol:'tcp\nCOMMIT'},{interface:'eth0'}])
    assert.throws(()=>update(base,{grant:{...allow,...patch}}));
  for (const patch of [{revision:1,revoke:0},{revoke:1},{revoke:'0'},{grant:allow},{grant:allow,revoke:0},
    {grant:{...allow,protocol:'all',port:null}},{original:20,item:null},{original:20,item:vlan(40)},
    {original:20,item:{...vlan(20),enabled:false}},{original:20,item:{...vlan(20),ipv4:vlan(40).ipv4}}])
    assert.throws(()=>update(open,patch));
  assert.throws(()=>check({...base,access:Array.from({length:65},(_,i)=>({...allow,port:i+1}))},parent));
  assert.deepEqual(update(open,{original:30,item:{...vlan(30),name:'Guest'}}).access,[allow]);
});

test('apply before save, reverse failed persistence, never enable offline pairs',()=>{
  const calls=[];
  const routing={guards:()=>calls.push('guards'),filter:(p,on)=>{assert.deepEqual(p.filter,rules(open,main));calls.push(on);}};
  const fail=()=>{throw Error('disk full');};
  assert.throws(()=>edit(base,open,main,fail,()=>false,routing),/online/);
  assert.deepEqual(calls,[]);
  assert.throws(()=>edit(base,open,main,fail,()=>true,routing),/disk/);
  assert.deepEqual(calls,['guards',true,false]);
  calls.length=0;
  const closed=update(open,{revoke:0});
  assert.throws(()=>edit(open,closed,main,fail,()=>true,routing),/disk/);
  assert.deepEqual(calls,[false,true]);
  edit(open,closed,main,()=>calls.push('saved'),()=>false,routing);
  assert.deepEqual(calls,[false,true,'saved']);
});
