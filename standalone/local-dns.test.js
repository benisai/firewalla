'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {spawn,execFileSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const dns=require('./local-dns');
const doh=require('./doh');
const {commands}=require('./native-dns');
const add=(state,name,ip)=>dns.change(state,{revision:state.revision,index:null,item:{name,ip}});
const update=(state,item)=>dns.change(state,{revision:state.revision,index:'servers',item},['10.10.0.1','fd00::1']);
const first=add(dns.empty,'Printer','10.10.0.20');
const pair=add(first,'PRINTER.home.arpa.','fd00:0::20');
const defaults='server=127.0.0.53\n';
const upstream=['192.0.2.53','2001:db8::53'];
test('local names share original Host formatting and support both address families',()=>{
  assert.equal(dns.hostText(pair),'10.10.0.20 printer.home.arpa\nfd00::20 printer.home.arpa\n');
  assert.equal(dns.hostText(dns.change(pair,{revision:2,index:1,item:null})),dns.hostText(first));
  assert.throws(()=>add(pair,'printer','fd00::20'));
  for (const name of ['foo.local','fire.walla','localhost','a.invalid','x\nserver=1.1.1.1','a..b','*','x'.repeat(64),'10.0.0.1'])
    assert.throws(()=>add(first,name,'10.10.0.50'));
  assert.throws(()=>dns.change(pair,{revision:1,index:0,item:null}));
});
test('upstreams preserve priority and reject loops, non-unicast and directive injection',()=>{
  assert.equal(dns.upstream(update(pair,upstream),defaults),'server=192.0.2.53\nserver=2001:db8::53\n');
  assert.equal(dns.upstream(update(pair,[]),defaults),defaults);
  for (const bad of ['10.10.0.1','fd00:0::1','localhost','::','::1','::ffff:127.0.0.1','0.0.0.0','127.0.0.53',
    'ff02::1','fe80::1%wan0','224.0.0.1','169.254.169.254','1.1.1.1#53','1.1.1.1\nserver=8.8.8.8'])
    assert.throws(()=>update(pair,[bad]));
  assert.throws(()=>update(pair,['fd00::53','fd00:0::53']));
  assert.throws(()=>update(pair,[...upstream,'1.1.1.1','8.8.8.8']));
});
test('native ACL imports ignore custom IPv6 servers, DoH takes precedence and VLANs have no fallback',t=>{
  const dir=fs.mkdtempSync('/tmp/fw-local-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const state=update(pair,upstream),file=dir+'/state';
  fs.writeFileSync(file,JSON.stringify(state));
  const custom=doh.configured(defaults,file);
  assert.equal(doh.target('off',custom),dns.upstream(state));
  assert.equal(doh.target('google',custom),'server=127.0.0.1#8855\n');
  const rules='server=/ads.example/\n';
  assert.equal(commands(rules+custom),commands(rules));
  const conf=dns.attach('no-resolv\n'+defaults,state,true);
  assert.match(conf,/servers-file=\/etc\/firewalla\/adblock\/upstream/);
  assert.ok(conf.includes(dns.directive));
  assert.doesNotMatch(conf,/^server=/m);
  assert.equal(doh.upstreams(dns.attach(defaults,state,false)),custom);
});
test('failed reload or persistence restores old records and upstreams',async()=>{
  let hosts,reloads=0,server;
  const io={managed:true,original:defaults,hosts:s=>{hosts=s;},attached:true,
    reload:()=>{if (++reloads===1) throw Error('reload');},switch:s=>{server=s;},save:()=>{throw Error('save');}};
  await assert.rejects(dns.commit(first,pair,io),/reload/);
  assert.equal(hosts,dns.hostText(first));
  assert.equal(reloads,2);
  await assert.rejects(dns.commit(first,update(first,upstream),io),/save/);
  assert.equal(server,defaults);
});
test('stock dnsmasq answers A, AAAA and PTR and reloads local records on HUP',
  {skip:!process.env.TEST_DNSMASQ,timeout:12000},async t=>{
    const dir=fs.mkdtempSync('/tmp/fw-dns-');
    const path=dir+'/hosts',conf=dir+'/dns.conf',forward=dir+'/upstream';
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    const socket=require('node:dgram').createSocket('udp4');
    await new Promise(resolve=>socket.bind(0,'127.0.0.1',resolve));
    const port=socket.address().port;
    await new Promise(resolve=>socket.close(resolve));
    fs.writeFileSync(path,dns.hostText(pair));
    const body=dns.attach('port='+port+'\nlisten-address=127.0.0.1\nbind-interfaces\nno-resolv\nno-hosts\nlocal=/home.arpa/\n'+defaults,pair,true);
    fs.writeFileSync(forward,'');
    fs.writeFileSync(conf,body.replace(dns.hosts,path).replace('/etc/firewalla/adblock/upstream',forward));
    execFileSync(process.env.TEST_DNSMASQ,['--test','--conf-file='+conf]);
    const proc=spawn(process.env.TEST_DNSMASQ,['--no-daemon','--conf-file='+conf],{stdio:'pipe'});
    t.after(()=>proc.kill());
    let log='';
    proc.stderr.on('data',buf=>{log+=buf;});
    async function waitForReads(count) {
      for(let i=0;i<80;i++) {
        if (log.split('read '+path).length>count) return;
        if (proc.exitCode!==null) break;
        await delay(40);
      }
      assert.fail(log);
    }
    await waitForReads(1);
    const resolver=new (require('node:dns').promises.Resolver)({tries:1,timeout:1000});
    resolver.setServers(['127.0.0.1:'+port]);
    assert.deepEqual(await resolver.resolve4('printer.home.arpa'),['10.10.0.20']);
    assert.deepEqual(await resolver.resolve6('printer.home.arpa'),['fd00::20']);
    assert.deepEqual(await resolver.reverse('10.10.0.20'),['printer.home.arpa']);
    fs.writeFileSync(path,dns.hostText(add(dns.empty,'desk','10.10.0.21')));
    proc.kill('SIGHUP');
    await waitForReads(2);
    await assert.rejects(resolver.resolve4('printer.home.arpa'),/ENOTFOUND|ENODATA/);
    assert.deepEqual(await resolver.resolve4('desk.home.arpa'),['10.10.0.21']);
    // Use a second loopback listener on an ephemeral port as the only upstream.
    const server=require('node:dgram').createSocket('udp4');
    await new Promise(resolve=>server.bind(0,'127.0.0.1',resolve));
    t.after(()=>server.close());
    server.on('message',(query,client)=>{
      const end=query.indexOf(0,12)+5;
      const reply=Buffer.concat([query.subarray(0,end),Buffer.from('c00c000100010000003c0004c0000235','hex')]);
      reply.writeUInt16BE(0x8180,2);
      reply.writeUInt16BE(1,6);
      reply.writeUInt32BE(0,8);
      server.send(reply,client.port,client.address);
    });
    fs.writeFileSync(forward,'server=127.0.0.1#'+server.address().port+'\n');
    proc.kill('SIGHUP');
    await waitForReads(3);
    assert.deepEqual(await resolver.resolve4('upstream.example'),['192.0.2.53']);
    assert.deepEqual(await resolver.resolve4('desk.home.arpa'),['10.10.0.21']);
  });
