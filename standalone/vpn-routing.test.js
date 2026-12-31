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

test('9D remains opt-in and an older dashboard cannot erase strictVPN',()=>{
  const strict=vpn.change(prefs,{...prefs,strictVPN:true},groups);
  assert.equal(vpn.empty.strictVPN,false);
  assert.equal(strict.strictVPN,true);
  assert.throws(()=>vpn.change(strict,{...prefs,revision:1},groups));
  for (const value of [null,1,'true',{},undefined])
    assert.throws(()=>vpn.check({...prefs,strictVPN:value}));
  assert.equal(vpn.change(strict,{...strict,strictVPN:false},groups).strictVPN,false);
});
test('guard is independent of tunnel state, blocks IPv6 and checks actual IPv4 egress before normal policy',()=>{
  const strict=vpn.render({...vpn.empty,strictVPN:true},groups,lan);
  assert.match(strict,/create table inet firewalla_vpn_routes/);
  assert.match(strict,/hook forward priority -10/);
  assert.match(strict,/protect iifname "lan0" jump require_vpn/);
  assert.match(strict,/require_vpn meta nfproto ipv4 oifname { "fwgc0", "tun_fwclient" } meta mark & 0x40000000 != 0 return/);
  assert.match(strict,/require_vpn drop\n$/);
  assert.doesNotMatch(strict,/ct state|hook input|hook output|select_vpn|ip saddr|return.*return/);
  assert.equal(vpn.render(vpn.empty,groups,lan),null);
});
test('strictVPN protects direct overrides and first matching groups and excludes normal WAN',()=>{
  const rules=def=>vpn.render({...prefs,strictVPN:true,defaultVpn:def},groups,lan).split('\n').filter(l=>l.includes(' protect iifname '));
  assert.deepEqual(rules(false),['add rule inet firewalla_vpn_routes protect iifname "lan0" ether saddr { '+a+', '+c+' } jump require_vpn']);
  assert.deepEqual(rules(true),['add rule inet firewalla_vpn_routes protect iifname "lan0" ether saddr { '+b+' } return',
    'add rule inet firewalla_vpn_routes protect iifname "lan0" jump require_vpn']);
  assert.doesNotMatch(vpn.render({...vpn.empty,strictVPN:true,defaultVpn:false},groups,lan),/jump require_vpn/);
});
test('a failed save never removes an existing guard, failed changes restore disk and firewall',()=>{
  const strict={...prefs,strictVPN:true};
  const calls=[];
  assert.throws(()=>vpn.commit(strict,prefs,groups,lan,()=>{throw Error('disk');},t=>calls.push(t)),/disk/);
  assert.deepEqual(calls,[]);
  assert.throws(()=>vpn.commit(strict,prefs,groups,lan,s=>calls.push(s),t=>{
    calls.push(t);
    if (!t.includes('require_vpn')) throw Error('nft');
  }),/nft/);
  assert.deepEqual(calls,[prefs,vpn.render(prefs,groups,lan),strict,vpn.render(strict,groups,lan)]);
});
test('migrate only the owned classifier in a checked, atomic batch',t=>{
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/vpn-nft-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const calls=[],table='firewalla_vpn_routes';
  let family='ip';
  const run=(args,text)=>{
    if (args[0]==='-j') return JSON.stringify({nftables:[{table:{name:table,family}}]});
    calls.push([args[0],text]);
  };
  const install=require('./policy-routing').classifier(table,dir+'/owner',run,['ip','inet']);
  const strict=vpn.render({...prefs,strictVPN:true},groups,lan);
  assert.throws(()=>install(strict),/in use/);
  fs.writeFileSync(dir+'/owner','1');
  install(strict);
  assert.equal(calls[0][0],'-c');
  assert.equal(calls[1][0],'-f');
  assert.equal(calls[0][1],calls[1][1]);
  assert.ok(calls[1][1].startsWith('delete table ip '+table+'\ncreate table inet '+table));
  family='inet';
  install(null);
  assert.equal(calls.at(-1)[1],'delete table inet '+table+'\n');
});

test('installer entry point renders all four nft batches before creating a tunnel',()=>{
  // Run the actual CLI in a fresh module cache. Stub Linux operations only.
  const setup=String.raw`
    import fs from 'node:fs';
    import os from 'node:os';
    import child from 'node:child_process';
    const {readlinkSync,mkdtempSync}=fs;
    fs.readlinkSync=(path,...args)=>/^\/proc\/(self|1)\/ns\/net$/.test(path)?path:readlinkSync(path,...args);
    fs.mkdtempSync=prefix=>mkdtempSync(os.tmpdir()+'/wg-cli-');
    child.execFileSync=(cmd,args,options)=>{
      if (cmd==='/usr/bin/wg'&&args[0]==='genkey') throw Error('end of nft test');
      if (cmd==='/usr/sbin/nft'&&args[0]==='-f') console.log(options.input);
      return '';
    };
    process.on('uncaughtException',err=>{
      if (err.message!=='end of nft test') {console.error(err.message);process.exitCode=1;}
    });
  `;
  const output=require('node:child_process').execFileSync(process.execPath,
    ['--no-addons','--import','data:text/javascript,'+encodeURIComponent(setup),require.resolve('./wireguard'),'selftest'],
    {encoding:'utf8'});
  assert.doesNotMatch(output,/undefined|0xffffffff/);
  assert.equal(output.match(/meta mark & 0x40000000 != 0 ether/g)?.length,4);
  assert.equal(output.match(/meta mark set meta mark & 0xbfffffff/g)?.length,4);
  assert.equal(output.match(/oifname { "fwgc0", "tun_fwclient" }/g)?.length,2);
});
