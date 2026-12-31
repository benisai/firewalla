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

const value={endpoint:'vpn.example.org',port:55555,address:'10.88.0.2',publicKey:peer.publicKey,
  allowedIPs:['192.0.2.0/24','198.51.100.4/32'],keepalive:20};
const change=(s,action,value)=>wg.changeClient(s,{revision:s.revision,action,value},ctx);
const saved=change(wg.client.empty,'save',value);
const active=change(saved,'enable',true);
test('client refuses unsafe fields, ambiguous destinations and changes while connected',()=>{
  assert.equal(saved.enabled,false);
  assert.equal(change(active,'enable',false).enabled,false);
  assert.throws(()=>change(active,'save',value));
  for (const patch of [{address:'10.10.0.2'},{address:'127.0.0.1'},{endpoint:'host:22'},{endpoint:'host\nDNS=x'},
    {port:0},{keepalive:-1},{publicKey:''},{privateKey:'secret'},{presharedKey:'secret'},
    {allowedIPs:['10.0.0.1/24']},{allowedIPs:['0.0.0.0/0','192.0.2.0/24']},{allowedIPs:['::/0']},{allowedIPs:[]}])
    assert.throws(()=>change(saved,'save',{...value,...patch}));
  assert.throws(()=>wg.checkClient(active,{...ctx,pskPeer:'different'}));
});
test('client marks only LAN originators and routes separately from WAN and QoS',()=>{
  for (const allowedIPs of [value.allowedIPs,['0.0.0.0/0']]) {
    const p=wg.clientPlan({...active,allowedIPs},ctx);
    assert.match(p.mark.join(' '),/-i lan0 -s 10.10.0.0\/24 .*--ctdir ORIGINAL .*0x40000000\/0x40000000/);
    assert.match(p.nat[0].join(' '),/-o fwgc0 .*MASQUERADE/);
    assert.equal(p.filter[0].at(-1),'FIREWALLA_POLICY');
    assert.ok(p.filter[2].includes('REPLY'));
    const rows=wg.layout(p.routes);
    assert.deepEqual(rows.slice(0,-2).map(row=>row[2]),allowedIPs);
    assert.match(rows.at(-2).join(' '),/iif lan0 lookup main priority 30789 suppress_prefixlength 0/);
    assert.match(rows.at(-1).join(' '),/lookup 30790 priority 30790/);
    assert.match(render({privateKey:'test'},p.peers),/Endpoint = vpn.example.org:55555/);
  }
});
test('provider parser isolates keys, ignores DNS and rejects duplicate peers and hooks',()=>{
  const key=Buffer.alloc(32,8).toString('base64');
  const text=['[Interface]','PrivateKey = '+key,'Address=10.88.0.2/24','DNS=1.1.1.1','[Peer]',
    'PublicKey='+peer.publicKey,'Endpoint=vpn.example.org:55555','PresharedKey='+key,
    'AllowedIPs='+value.allowedIPs.join(', ')].join('\n');
  const parsed=wg.parseProfile(text);
  assert.deepEqual(parsed.value,value);
  assert.equal(parsed.presharedKey,key);
  assert.ok(!JSON.stringify(wg.clientPlan(change(saved,'save',parsed.value),ctx)).includes(key));
  for (const extra of ['[Peer]','PostUp=whoami','PrivateKey=x','AllowedIPs=0.0.0.0/0'])
    assert.throws(()=>wg.parseProfile(text+'\n'+extra));
});

test('client rollback removes only successfully installed split routes and rules',t=>{
  const fs=require('node:fs'),dir=fs.mkdtempSync(require('node:os').tmpdir()+'/wg-route-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const spec=wg.clientPlan(active,ctx).routes;
  const rows={route:[],rule:[]};
  let failAt=2;
  function exec(kind,op,...args) {
    if (kind==='-j') return JSON.stringify(rows[op]);
    if (op==='del') return assert.deepEqual(rows[kind].pop().args,args);
    if (rows.route.length+rows.rule.length+1===failAt) throw Error('rejected');
    rows[kind].push(kind==='route'?{args,dst:args[1].replace(/\/32$/,''),table:30790,dev:spec.name}:
      {args,priority:Number(args[args.indexOf('priority')+1])});
  }
  const control=require('./standby').controller(exec,dir+'/journal',wg.layout,30790);
  for (failAt of [2,3,4]) {
    assert.throws(()=>control.route(spec),/rejected/);
    control.free();
  }
  failAt=0;
  control.route(spec);
  assert.equal(rows.route.length,2);
  control.reset();
  control.free();
  rows.rule.push({priority:30790});
  assert.throws(()=>control.route(spec),/in use/);
  assert.equal(rows.rule.length,1);
});

test('wg setconf uses a private file, removes it on failure and never echoes rejected keys',t=>{
  const fs=require('node:fs'),dir=fs.mkdtempSync(require('node:os').tmpdir()+'/wg-config-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  assert.equal(wg.configDir,'/etc/wireguard');
  const keys={privateKey:Buffer.alloc(32,4).toString('base64'),presharedKey:Buffer.alloc(32,5).toString('base64'),pskPeer:peer.publicKey};
  for (const p of [wg.serverPlan(enabled,ctx),wg.clientPlan(active,ctx)]) {
    const inspect=(action,dev,path)=>{
      assert.equal(action,'setconf');
      assert.equal(dev,p.dev);
      assert.ok(path.startsWith(dir+'/firewalla-'));
      assert.equal(fs.statSync(path).mode&0o777,0o600);
      const body=fs.readFileSync(path,'utf8');
      assert.ok(body.includes(keys.privateKey)&&body.includes(keys.presharedKey));
    };
    wg.configure(p,keys,inspect,dir);
    assert.deepEqual(fs.readdirSync(dir),[]);
    for (const msg of ['Permission denied','Configuration parsing error']) {
      const reject=(...args)=>{
        inspect(...args);
        throw Object.assign(Error(keys.privateKey),{stderr:msg+' '+keys.presharedKey});
      };
      assert.throws(()=>wg.configure(p,keys,reject,dir),{message:'WireGuard setconf failed on '+p.dev+' ('+msg+')'});
      assert.deepEqual(fs.readdirSync(dir),[]);
    }
  }
});

test('site accepts only a distinct private LAN and public peer settings',()=>{
  const site=wg.site;
  const values={remote:'10.20.0.0/24',listenPort:51822,endpoint:'',port:51822,publicKey:peer.publicKey};
  const update=(s,action,value)=>site.change(s,{revision:s.revision,action,value},ctx);
  const initial=update(site.empty,'key',true);
  for (const remote of ['0.0.0.0/0','10.0.0.0/8','10.10.0.0/25','10.20.0.1/24','10.20.0.1/32',
    '192.168.0.0/15','172.32.0.0/16','::/0','bad'])
    assert.throws(()=>update(initial,'save',{...values,remote}));
  for (const patch of [{privateKey:'secret'},{publicKey:'bad'},{endpoint:'10.20.0.1'},{endpoint:'bad;host'},
    {listenPort:51821},{listenPort:53},{port:65536}])
    assert.throws(()=>update(initial,'save',{...values,...patch}));
  const s=update(initial,'save',values);
  assert.equal(s.enabled,false);
  assert.throws(()=>site.check(s,{...ctx,publicKey:peer.publicKey}));
  const live=update(s,'enable',true);
  assert.throws(()=>update(live,'save',values));
  assert.throws(()=>site.change(live,{revision:s.revision,action:'enable',value:false},ctx));
  assert.equal(update(live,'enable',false).enabled,false);
  assert.equal(wg.siteGuard(s),null);
  assert.match(wg.siteGuard(live),/ip daddr 10\.20\.0\.0\/24 oifname != "fwsite0" drop/);
});
test('site routes only the remote prefix, preserving addresses and policy checks both ways',()=>{
  for (const endpoint of ['','site.example.org']) {
    const s={...wg.site.empty,publicKey:peer.publicKey,endpoint,enabled:true,remote:'172.16.0.0/16'};
    const p=wg.site.plan(wg.site.check(s,ctx),ctx);
    assert.deepEqual(p.nat,[]);
    assert.deepEqual(p.route,['-4','route','add','unicast',s.remote,'dev','fwsite0','table','main','src','10.10.0.1','proto','197']);
    assert.deepEqual(p.peers[0].allowedIPs,[s.remote]);
    assert.equal(p.peers[0].persistentKeepalive,endpoint?25:0);
    assert.equal(p.peers[0].endpoint,endpoint?endpoint+':51822':undefined);
    assert.equal(p.filter.length,7);
    assert.match(p.filter[0].join(' '),/wan0 -p udp --dport 51822/);
    for (const [i,src,dst] of [[1,ctx.plan.network,s.remote],[4,s.remote,ctx.plan.network]]) {
      assert.deepEqual(p.filter[i].slice(5,9),['-s',src,'-d',dst]);
      assert.equal(p.filter[i].at(-1),'FIREWALLA_POLICY');
      assert.deepEqual(p.filter[i+1],[...p.filter[i].slice(0,-1),'ACCEPT']);
      assert.match(p.filter[i+2].join(' '),/REPLY --ctstate ESTABLISHED,RELATED -j ACCEPT/);
    }
  }
});
