'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const a=require('./path-audit');
test('16A checks both route families and rejects stale, duplicate and redirected VPN paths',()=>{
  const r={routes:[{dst:'default',dev:'fwout2',table:30601}],rules:[{priority:30601,iif:'fwv2',table:30601}]};
  a.verifyTable(r,30601,'fwv2','fwout2');
  for(const [lan,dev] of [['fwv3','fwout2'],['fwv2','fwout1'],['fwv2',null]]) assert.throws(()=>a.verifyTable(r,30601,lan,dev));
  r.rules.push(r.rules[0]);assert.throws(()=>a.verifyTable(r,30601,'fwv2','fwout2'));
});
test('16A tolerates dynamic leases and handles but detects policy changes',()=>{
  const rules=(handle,elem,policy)=>a.canonical(JSON.stringify({nftables:[{set:{flags:['timeout'],elem}},{chain:{handle,policy}}]}));
  assert.equal(rules(1,[],'drop'),rules(5,[1],'drop'));
  assert.notEqual(rules(1,[],'drop'),rules(1,[],'accept'));
});
test('16A requires both LAN DNS transports and assigned gateway',()=>{
  const l={lan:'eth0',network:'10.0.0.0/24',gateway:'10.0.0.1'};
  const rows=[{ifname:'eth0',flags:['UP'],addr_info:[{local:l.gateway,prefixlen:24}]}];
  const sockets=['tcp','udp'].map(p=>p+' LISTEN 0 32 10.0.0.1:53 0.0.0.0:*');
  a.verifyLan(l,rows,sockets,[]);
  assert.throws(()=>a.verifyLan(l,rows,sockets.slice(1),[]));
  assert.throws(()=>a.verifyLan(l,rows,sockets,[{lan:'eth0',gateway:'fd01::1'}]));
});
const restore=require('./network-recovery');
test('16B recovers roles, keeps secrets out and stages port forwards disabled',()=>{
  const files={'service-vpn1.json':{enabled:true,slot:1,lan:'fwv5',resolver:'tunnel',strict:true,privateKey:'hidden'},
    'standby.json':{name:'eth3',mac:'hidden'},'nat.json':{items:[{lan:'eth1',enabled:true}]},
    'service-time.json':{enabled:true,lan:'eth1',source:'pool.ntp.org',redirect:true}};
  const src={wan:'eth0',lan:'eth1',gateway:'10.0.0.1',network:'10.0.0.0/24'};
  const dst={...src,lan:'inside',wan:'outside'};
  const data=restore.capture(file=>files[file]||null);
  assert.ok(!JSON.stringify(data).includes('hidden'));
  const p=restore.plan(data,src,dst,'eth3=backup0');
  assert.equal(p.ops[0].put.backup,'backup0');
  assert.deepEqual(p.ops[1].put.item,{lan:'inside',enabled:false});
  assert.equal(p.services[0].put.values.redirect,false);
  assert.throws(()=>restore.plan(data,src,dst,'eth3=inside'));
  assert.throws(()=>restore.plan(data,src,{...dst,gateway:'other'}));
  assert.throws(()=>restore.check({...data,services:{bad:{}}}));
  assert.ok(!restore.emptyTarget('nat',{items:[{}]}));
});
test('16B failed edit reverses completed network operations in dependency order',async()=>{
  const actions=[];
  await assert.rejects(restore.replay([1,2,3].map(n=>({key:'test',put:n,del:-n})),require('./backup').transaction,
    (_,n)=>{if(n===3)throw Error('reject');actions.push(n);}),/reapplied/);
  assert.deepEqual(actions,[1,2,-2,-1]);
});
const health=require('./service-health');
test('16C readiness needs the expected service process and endpoint',()=>{
  const ctx={links:[{lan:'eth1',gateway:'10.0.0.1'}]};
  const text='udp UNCONN 0 0 10.0.0.1:1812 0.0.0.0:* users:(("freeradius",pid=56,fd=4))';
  const matches=(id,lines,pid)=>health.bindings(id,{lan:'eth1'},ctx,lines,pid);
  assert.ok(matches('radius',text,56));
  assert.ok(!matches('radius',text,5));
  assert.ok(!matches('radius',text.replace('10.0.0.1','0.0.0.0'),56));
  assert.ok(!matches('guest',text,56));
});
test('16C supervisor separates unavailable, stale and degraded from ready',()=>{
  const config={enabled:true,revision:2},status={checkedAt:1,verified:true,healthy:true,revision:2};
  const sample=(now,s)=>health.warnings(now,p=>p.endsWith('service-radius.json')?config:p.endsWith('radius/status')?s:null);
  assert.deepEqual(sample(2,status),[]);
  assert.match(sample(50000,status)[0],/stale/);
  assert.match(sample(2,{...status,revision:1})[0],/stale/);
  assert.match(sample(2,{...status,verified:false})[0],/degraded/);
});
test('16C upgrade snapshots before package changes and restores before worker recovery',()=>{
  const fs=require('node:fs'),sh=fs.readFileSync('standalone/install-ubuntu.sh','utf8');
  const start=sh.indexOf('trap rollback_devices EXIT');
  assert.ok(start>0&&sh.indexOf('service-upgrade.sh" snapshot')>start);
  assert.ok(sh.indexOf('service-upgrade.sh" snapshot')<sh.indexOf('bash "$work/app/standalone/install-services.sh"'));
  assert.ok(sh.indexOf('service-upgrade.sh" restore')<start);
  require('node:child_process').execFileSync('bash',['-n','standalone/service-upgrade.sh']);
});
