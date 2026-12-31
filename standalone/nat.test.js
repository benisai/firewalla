'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {change,render,empty,commit}=require('./nat');
const lan={lan:'fwv20',online:true,network:'10.20.0.0/24',gateway:'10.20.0.1',range:{from:'10.20.0.100',to:'10.20.0.249'}};
const ctx={links:[lan,{lan:'wan0',wanOnly:true,gateway:'192.0.2.1'},{lan:'wan1',wanOnly:true}],ssh:2222,reservations:[]};
const rule={type:'forward',lan:lan.lan,protocol:'tcp',dport:9443,toIP:'10.20.0.20',toPort:443,source:'203.0.113.0/24',loopback:false,enabled:true};
const bypass={type:'bypass',lan:lan.lan,wan:'wan1',dst:'192.168.50.0/24',enabled:true};
test('forwards start closed, enable explicitly and revoke even established translations',()=>{
  const draft=change(empty,{revision:0,index:null,item:{...rule,enabled:false}},ctx);
  assert.deepEqual(render(draft.items,ctx).nat.lines,[]);
  const state=change(draft,{revision:1,index:0,item:true},ctx);
  const {filter,nat}=render(state.items,ctx);
  assert.deepEqual(nat.lines,['-A FW_PRERT_PORT_FORWARD -s 203.0.113.0/24 -i wan0 -p tcp -m tcp --dport 9443 -m addrtype --dst-type LOCAL --limit-iface-in -j DNAT --to-destination 10.20.0.20:443']);
  assert.match(filter.hooks[0],/--ctstate DNAT/);
  assert.match(filter.lines[0],/-i wan0 -o fwv20 -s 203.0.113.0\/24 .*--ctorigdstport 9443 .*ORIGINAL .*ACCEPT/);
  assert.match(filter.lines[1],/REPLY .*RETURN/);
  const removed=change(state,{revision:2,index:0,item:null},ctx);
  assert.deepEqual(render(removed.items,ctx).filter.lines,['-A FW_PF_IN -j DROP']);
});
test('reject unsafe targets, reserved ports, untrusted fields and conflicting forwards',()=>{
  for (const patch of [{toIP:'10.20.0.1'},{toIP:'10.20.0.255'},{toIP:'10.20.1.1'},{toPort:0},{protocol:'all'},
    {dport:22},{dport:2222},{dport:53},{dport:80},{protocol:'udp',dport:68},{dport:65536},{source:'0.0.0.0/0'},
    {source:'203.0.113.1/24'},{source:'1.2.3.4/32\nCOMMIT'},{args:'-j ACCEPT'},{lan:'wan0'}])
    assert.throws(()=>render([{...rule,...patch}],ctx));
  assert.throws(()=>render([rule,rule],ctx),/Duplicate/);
  assert.throws(()=>render([{...bypass,wan:lan.lan}],ctx));
  assert.throws(()=>render([{...bypass,dst:'0.0.0.0/0'}],ctx));
});
test('pool addresses need an attached reservation before enable',()=>{
  const item={...rule,toIP:'10.20.0.100',enabled:false};
  assert.throws(()=>render([item],ctx),/Reserve/);
  const next={...ctx,reservations:[{lan:lan.lan,ip:item.toIP}]};
  const draft=change(empty,{revision:0,index:null,item},next);
  const enable=()=>change(draft,{revision:1,index:0,item:true},next);
  assert.throws(enable,/pending/);
  next.links=[{...lan,ready:true},ctx.links[1]];
  assert.equal(enable().items[0].enabled,true);
});
test('loopback is LAN scoped and bypass preserves source only to the selected network',()=>{
  const {nat,filter}=render([{...rule,protocol:'udp',loopback:true},bypass],ctx);
  assert.match(nat.lines[1],/-s 10.20.0.0\/24 -d 192.0.2.1\/32 -i fwv20 -p udp/);
  assert.match(nat.lines[2],/--ctorigdstport 9443 --ctorigdst 192.0.2.1 .*DNAT -j MASQUERADE/);
  assert.match(filter.lines[2],/-i fwv20 -o fwv20 .*FIREWALLA_POLICY/);
  assert.match(nat.lines[3],/-s 10.20.0.0\/24 -d 192.168.50.0\/24 -o wan1 -j ACCEPT/);
});
test('table failure or persistence failure rolls back only owned chains',()=>{
  const next=render([rule],ctx);
  for (const fail of ['nat','save']) {
    const calls=[];
    assert.throws(()=>commit(next,null,()=>{throw Error('save');},(input,check)=>{
      if (!check) {
        calls.push(input);
        if (fail==='nat'&&input.startsWith('*nat')) throw Error('nat');
      }
    }),new RegExp(fail));
    assert.match(calls.at(-1),/-D FIREWALLA_FWD .*\n-F FW_PF_IN/);
    assert.ok(calls.every(s=>!s.includes('-F FIREWALLA_FWD')));
    assert.equal(calls.length,fail==='nat'?3:4);
  }
});
