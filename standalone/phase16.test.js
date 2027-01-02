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
