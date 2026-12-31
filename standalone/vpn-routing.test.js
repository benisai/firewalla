'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vpn=require('./vpn-routing');
const wg=require('./wireguard');
const lan={lan:'lan0',network:'10.10.0.0/24'};
const [a,b,c]=['02:00:00:00:00:01','02:00:00:00:00:02','02:00:00:00:00:03'];
const groups={items:[{uid:'1',members:[a,b]},{uid:'2',members:[a,b,c]}]};
const prefs={revision:0,defaultVpn:false,rules:[{scope:'tag:1',state:null},{scope:'tag:2',state:true},{scope:a,state:true}]};
test('VPN selection validates targets and revisions and retains offline exceptions',()=>{
  const next=vpn.change(vpn.empty,prefs,groups,new Set([a]));
  assert.equal(next.revision,1);
  assert.throws(()=>vpn.change(next,prefs,groups));
  assert.equal(vpn.change(next,next,groups,new Set()).revision,2);
  for (const rule of [{scope:'tag:3',state:true},{scope:'vlan:20',state:null},{scope:b,state:true},
    {scope:a,state:false},{scope:'bad',state:true},{scope:a,state:null,key:'x'}])
    assert.throws(()=>vpn.change(vpn.empty,{...prefs,rules:[rule]},groups,new Set([a])));
  assert.throws(()=>vpn.check({...prefs,rules:prefs.rules.concat(prefs.rules)}));
  assert.throws(()=>vpn.check({...prefs,defaultVpn:'wan'}));
  assert.throws(()=>vpn.render(prefs,groups,{...lan,lan:'lan";drop'}));
});
test('legacy main LAN remains unchanged and only the VPN bit on original main LAN packets is cleared',()=>{
  assert.equal(vpn.render(vpn.empty,groups,lan),null);
  const text=vpn.render({...vpn.empty,defaultVpn:false},groups,lan);
  assert.match(text,/prerouting priority -140/);
  assert.match(text,/iifname "lan0" ip saddr 10.10.0.0\/24 ct direction original meta mark & 0x40000000 != 0 meta mark set meta mark & 0xbfffffff/);
  assert.doesNotMatch(text,/ether saddr|drop|masquerade|0x1ff/);
  for (const name of ['fwgc0','tun_fwclient']) {
    const p=wg.clientPlan(wg.client.empty,{plan:lan},name);
    assert.equal(p.mark.at(-1),wg.bit+'/'+wg.bit);
    assert.ok(p.filter[0].includes('FIREWALLA_POLICY'));
  }
});
test('device overrides groups, first group wins, membership and defaults recompile',()=>{
  assert.ok(vpn.render(prefs,groups,lan).includes('ether saddr != { '+a+', '+c+' }'));
  assert.ok(vpn.render({...prefs,defaultVpn:true},groups,lan).includes('ether saddr { '+b+' }'));
  assert.throws(()=>vpn.render(prefs,{items:[]},lan),/Missing VPN group/);
  const reordered={...prefs,rules:[prefs.rules[1],prefs.rules[0],prefs.rules[2]]};
  assert.ok(vpn.render(reordered,groups,lan).includes([a,b,c].join(', ')));
  assert.ok(vpn.render(prefs,{items:[groups.items[0],{uid:'2',members:[]}]},lan).includes('{ '+a+' }'));
});
test('failed VPN updates restore the previous classifier and group deletion checks saved scopes',t=>{
  const path=fs.mkdtempSync(require('node:os').tmpdir()+'/vpn-routing-')+'/';
  t.after(()=>fs.rmSync(path,{recursive:true,force:true}));
  fs.writeFileSync(path+'vpn-routes.json',JSON.stringify(prefs));
  assert.equal(vpn.referenced('tag:1',path),true);
  assert.equal(vpn.referenced('tag:3',path),false);
  for (const fail of ['apply','save']) {
    const calls=[];
    assert.throws(()=>vpn.commit(prefs,vpn.empty,groups,lan,()=>{throw Error('save');},text=>{
      calls.push(text); if (!text&&fail==='apply') throw Error('apply');
    }),new RegExp(fail));
    assert.deepEqual(calls,[null,vpn.render(prefs,groups,lan)]);
  }
});
