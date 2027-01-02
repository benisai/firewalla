'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.cwd()+'/standalone/';
const {render,defaults,target,upstreams,replace,selected,switchProvider}=require(base+'doh');
const {resolver}=require(base+'dns-policy');
const {commands}=require(base+'native-dns');
const {command}=require(base+'adblock-ui');
const {apply}=require(base+'adblock');
const original='server=127.0.0.53\nserver=9.9.9.9\n';
const rules='# local\nserver=/ads.test/\nserver=/good.ads.test/#\n';

test('Firewalla stamps render one IPv4 DoH endpoint without external catalogs or bootstrap DNS',()=>{
  for (const [i,name] of ['cloudflare','google','quad9'].entries()) {
    const text=render(name);
    assert.ok(text.includes("listen_addresses = ['127.0.0.1:"+(8854+i)+"']"));
    assert.ok(text.includes('server_names = ["'+name+'"]'));
    assert.equal(text.match(/^\[static\./gm).length,1);
    for (const setting of ['doh_servers = true','dnscrypt_servers = false','ignore_system_dns = true',
      'bootstrap_resolvers = []','netprobe_timeout = 0']) assert.ok(text.includes(setting));
    assert.doesNotMatch(text,/%DNSCRYPT_|^urls\s*=|^netprobe_address/m);
    assert.deepEqual(command({action:'doh',value:name}),['doh',name]);
  }
  for (const value of ['__proto__','constructor','cloudflare\n','off/../../',null,{}])
    assert.throws(()=>command({action:'doh',value}));
});
test('stock and exempt resolvers have only one upstream selection and native blocks remain intact',()=>{
  const proxy=target('cloudflare',original);
  const body=replace(rules+original,proxy);
  assert.equal(selected(body),'cloudflare');
  assert.equal(upstreams(body),proxy);
  assert.equal(commands(body),commands(rules));
  assert.equal(replace(body,original),rules+original);
  assert.equal(defaults(original.replace(/^server=/gm,'# original server=')),original);
  assert.throws(()=>selected(body+original));
  const plain=resolver({gateway:'10.10.0.1',dnsmasq:original},true);
  assert.match(plain,/servers-file=\/etc\/firewalla\/adblock\/upstream/);
  assert.doesNotMatch(plain,/^server=/m);
});
test('provider changes probe first, preserve previous selection on failure and restore configured DNS',async()=>{
  const state={servers:rules+original,upstream:original};
  const calls=[];
  const io={read:key=>state[key],write:(k,v)=>{calls.push(k);state[k]=v;},signal:()=>calls.push('reload'),
    start:n=>calls.push('start '+n),stop:n=>calls.push('stop '+n),check:()=>calls.push('check')};
  await switchProvider('cloudflare',original,io);
  assert.deepEqual(calls,['start cloudflare','check','upstream','servers','reload']);
  const saved={...state};
  await assert.rejects(switchProvider('google',original,{...io,start:()=>{throw Error('probe');}}),/probe/);
  assert.deepEqual(state,saved);
  let count=0;
  await assert.rejects(switchProvider('quad9',original,{...io,signal:()=>{if (!count++) throw Error('reload');}}),/reload/);
  assert.deepEqual(state,saved);
  assert.equal(count,2);
  await switchProvider('off',original,io);
  assert.deepEqual(state,{servers:rules+original,upstream:original});
});
test('filter updates and disabling ad blocking preserve exclusive DoH selection',async t=>{
  const dir=fs.mkdtempSync('/tmp/fw-doh-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const proxy=target('quad9',original);
  for (const [file,text] of Object.entries({servers:rules+proxy,'block.txt':'ads.example','allow.txt':''}))
    fs.writeFileSync(dir+'/'+file,text);
  for (const mode of ['apply','disable','local','subscriptions']) {
    await apply(mode,dir,{attached:()=>false,check:()=>{}});
    assert.equal(upstreams(fs.readFileSync(dir+'/servers','utf8')),proxy);
  }
});

test('boot keeps DHCP, changes both DNS paths together and restores only the saved proxy',async t=>{
  const {prepare}=require(base+'doh');
  const dir=fs.mkdtempSync('/tmp/fw-doh-')+'/';
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=dir+'router.conf',started=[];
  const boot=async()=>{
    fs.writeFileSync(file,'no-resolv\n'+original+'dhcp-authoritative\n');
    await prepare(dir,file,name=>started.push(name));
    const conf=fs.readFileSync(file,'utf8');
    assert.equal(defaults(conf),original);
    assert.equal(upstreams(conf),'');
    assert.match(conf,/dhcp-authoritative/);
    assert.equal(upstreams(fs.readFileSync(dir+'servers','utf8')),fs.readFileSync(dir+'upstream','utf8'));
  };
  fs.writeFileSync(dir+'servers',rules);
  await boot();
  assert.deepEqual(started,[]);
  assert.equal(fs.readFileSync(dir+'upstream','utf8'),original);
  fs.writeFileSync(dir+'servers',rules+target('google',original));
  await boot();
  assert.deepEqual(started,['google']);
  assert.equal(fs.readFileSync(dir+'upstream','utf8'),target('google',original));
});

test('Unbound uses the local DNSSEC template and rejects insecure resolver switches',async()=>{
  const {render,verify}=require('./unbound');
  const conf=render();
  assert.match(conf,/trust-anchor-file: "\/usr\/share\/dns\/root.key"/);
  assert.match(conf,/harden-dnssec-stripped: yes/);
  assert.doesNotMatch(conf,/\/home\/pi|{{|control-enable|tcp-upstream: yes/);
  const address=target('unbound',original);
  assert.equal(selected(address),'unbound');
  assert.match(conf,/port: 8953/);
  assert.deepEqual(commands(replace(rules+original,address)),commands(rules));
  const ok=';; status: NOERROR\n;; flags: qr rd ra ad;';
  verify(d=>d==='.'?ok:'status: SERVFAIL');
  assert.throws(()=>verify(()=>ok));
  assert.throws(()=>verify(()=>ok.replace(' ad','')));
});
