'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const wg=require('./wireguard');
const render=require('../extension/wireguard/render');
const ctx={networks:['10.10.0.0/24','10.0.5.0/24'],ports:[51821],
  plan:{lan:'lan0',wan:'wan0',network:'10.10.0.0/24',gateway:'10.10.0.1'}};
const peer={name:'Phone',ip:'10.189.0.2',internet:false,publicKey:Buffer.alloc(32,7).toString('base64')};
const edit=(s,action,value)=>wg.changeServer(s,{revision:s.revision,action,value},ctx);
const first=edit(wg.server.empty,'add',peer);
const enabled=edit(first,'enable',true);
test('server enrollment is opt-in, keyed by unique public key and exact tunnel address',()=>{
  assert.equal(first.enabled,false);
  assert.equal(edit(enabled,'remove',0).enabled,false);
  assert.throws(()=>edit(wg.server.empty,'enable',true));
  for (const patch of [{ip:'10.189.0.1'},{ip:'10.189.0.0'},{ip:'10.189.0.255'},{ip:'10.0.5.4'},
    {publicKey:'bad'},{publicKey:Buffer.alloc(32).toString('base64')},{internet:'true'},{privateKey:'key'}])
    assert.throws(()=>edit(wg.server.empty,'add',{...peer,...patch}));
  assert.throws(()=>edit(first,'add',{...peer,ip:'10.189.0.3'}));
  assert.throws(()=>edit(first,'add',{...peer,publicKey:Buffer.alloc(32,5).toString('base64')}));
  assert.throws(()=>wg.checkServer(enabled,{...ctx,publicKey:peer.publicKey}));
  for (const patch of [{address:'10.10.0.4/24'},{address:'8.8.8.1/24'},{listenPort:51821},
    {listenPort:53},{endpoint:'host\nPostUp=abc'},{listenPort:65536}])
    assert.throws(()=>wg.checkServer({...wg.server.empty,...patch},ctx));
});
test('server plan preserves the base guard, confines replies and only NATs opted-in peers',()=>{
  const plan=wg.serverPlan(enabled,ctx);
  assert.deepEqual(plan.peers[0].allowedIPs,['10.189.0.2/32']);
  assert.deepEqual(plan.nat,[]);
  const rules=wg.transaction(plan.filter,true);
  assert.match(rules,/-i wan0 -p udp --dport 51820/);
  assert.match(rules,/-i fwgs0 -o lan0 .*ORIGINAL .*FIREWALLA_POLICY/);
  assert.match(rules,/-i lan0 -o fwgs0 .*REPLY .*ESTABLISHED,RELATED/);
  assert.doesNotMatch(rules,/-o wan0|-F /);
  assert.match(rules,/-A FIREWALLA_FWD -j DROP\nCOMMIT/);
  assert.doesNotMatch(wg.transaction(plan.filter,false),/-D FIREWALLA_FWD -j DROP/);
  const full=wg.serverPlan({...enabled,peers:[{...peer,internet:true}]},ctx);
  assert.match(full.nat[0].join(' '),/-s 10.189.0.2\/32 -o wan0 .*MASQUERADE/);
  assert.match(render({privateKey:'test',listenPort:plan.listenPort},plan.peers),/AllowedIPs = 10.189.0.2\/32/);
});
test('failed apply or save restores prior WireGuard runtime',()=>{
  for (const fail of ['apply','save']) {
    const log=[];
    const ops={up:x=>{log.push(x);if (x==='new'&&fail==='apply') throw Error(fail);},down:()=>log.push('down')};
    assert.throws(()=>wg.transition('old','new',ops,()=>{throw Error(fail);}));
    assert.deepEqual(log,['down','new','down','old']);
  }
});
