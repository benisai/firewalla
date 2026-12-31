'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const {execFileSync}=require('node:child_process');
const ov=require('./openvpn');
const ctx={plan:{network:'10.10.0.0/24',gateway:'10.10.0.1',lan:'lan0',wan:'wan0'},ports:[51820],networks:['10.10.0.0/24']};
const peer={name:'Laptop',cn:'fw-'+'a'.repeat(32),ip:'10.190.0.2'};
const settings={address:'10.190.0.1/24',endpoint:'vpn.example.com',listenPort:1194,internet:false};
const edit=(old,role,action,value,busy=false)=>ov.change(old,{revision:old.revision,role,action,value},ctx,busy);
const saved=edit(ov.empty,'server','save',settings);
const issued={...saved,server:{...saved.server,peers:[peer]}};
const active=edit(issued,'server','enable',true);
test('OpenVPN server protects existing routes, profiles, reserved ports and revision',()=>{
  assert.throws(()=>edit(saved,'server','enable',true));
  for (const patch of [{address:'10.10.0.1/24'},{address:'10.190.0.2/24'},{listenPort:51820},
    {endpoint:'bad\nup script'},{internet:1},{key:'no'}])
    assert.throws(()=>edit(ov.empty,'server','save',{...settings,...patch}));
  assert.throws(()=>edit(issued,'server','save',{...settings,listenPort:4433}));
  assert.throws(()=>ov.change(active,{revision:0,role:'server',action:'enable',value:false},ctx));
  assert.equal(edit(active,'server','revoke',peer.cn).server.enabled,false);
  const body=ov.serverConfig(active.server,ctx.plan,'/run/test/');
  assert.match(body,/dev tun_fwvpn\nproto udp4\nport 1194/);
  assert.match(body,/ccd-exclusive/);
  assert.match(body,/push "route 10.10.0.0 255.255.255.0"/);
  assert.doesNotMatch(body,/management|redirect-gateway|duplicate-cn|client-to-client|\/home\/pi|cipher AES-128-CBC/);
  const plan=ov.planFor('server',active.server,ctx);
  assert.equal(plan.nat.length,0);
  assert.ok(plan.filter.some(r=>r.includes('FIREWALLA_POLICY')&&r.includes(peer.ip)));
  assert.equal(ov.planFor('server',{...active.server,internet:true},ctx).nat.length,1);
});
test('OpenVPN client shares marked LAN routing with WireGuard exclusively',()=>{
  assert.throws(()=>edit(saved,'client','enable',true));
  const imported={...saved,client:{...saved.client,remote:'vpn.example.com:1194'}};
  assert.throws(()=>edit(imported,'client','enable',true,true));
  for (const allowedIPs of [[],['192.168.0.2/24'],['0.0.0.0/0','10.0.0.0/8'],['::/0']])
    assert.throws(()=>edit(imported,'client','save',{allowedIPs}));
  const client=edit(imported,'client','save',{allowedIPs:['192.0.2.0/24']}).client;
  const plan=ov.planFor('client',client,ctx);
  assert.deepEqual(plan.routes.prefixes,client.allowedIPs);
  assert.equal(plan.routes.name,'tun_fwclient');
  assert.ok(plan.filter[0].includes('FIREWALLA_POLICY'));
  assert.ok(plan.mark.includes('ORIGINAL'));
  assert.ok(plan.nat[0].includes('MASQUERADE'));
});
test('local CA issues distinct client/server credentials and original parser round trips the profile',t=>{
  const dir=fs.mkdtempSync(os.tmpdir()+'/firewalla-ovpn-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  ov.certificate(dir+'/ca','Test-CA');
  for (const side of ['server','client']) {
    ov.certificate(dir+'/'+side,side,side+'Auth',dir+'/ca');
    execFileSync('openssl',['verify','-purpose','ssl'+side,'-CAfile',dir+'/ca.crt',dir+'/'+side+'.crt']);
  }
  const read=name=>fs.readFileSync(dir+'/'+name,'utf8');
  const text=ov.exportProfile(settings,{ca:read('ca.crt'),cert:read('client.crt'),key:read('client.key'),'tls-crypt':'TEST'});
  const parsed=ov.parseProfile(text);
  assert.equal(parsed.remote,'vpn.example.com:1194');
  assert.deepEqual(ov.parseProfile(parsed.body),parsed);
  assert.match(parsed.body,/remote-cert-tls server/);
  assert.throws(()=>ov.parseProfile(text.replace(read('client.key').trim(),read('server.key').trim())));
  for (const line of ['plugin /tmp/x','up /tmp/x','setenv opt up /tmp/x','log /tmp/out','ca /tmp/ca','remote other 443',
    'route-up /tmp/run','management localhost 1234','cipher AES-128-CBC','auth-user-pass passwords','<connection>'])
    assert.throws(()=>ov.parseProfile(text+line+'\n'),line);
});
