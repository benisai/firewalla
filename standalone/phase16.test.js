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

const web=require('./lan-web'), management=require('./management');
const plan={lan:'testlan',network:'127.0.0.0/8',gateway:'127.0.0.1'};
test('16D limits management to a canonical LAN subset and audits the correct port',()=>{
  for(const src of ['127.0.0.1/24','127.0.0.0/7','10.0.0.1/32','0.0.0.0/0','127.0.0.0/8\n','127.0.0.1/33'])
    assert.throws(()=>web.restricted(plan,src));
  const scoped=web.restricted(plan,'127.0.0.2/32');
  assert.match(web.rule(scoped).join(' '),/-s 127.0.0.2\/32 .*--dport 443/);
  assert.throws(()=>web.listener(scoped));
  const {listeners}=require('./security');
  const rows=[6379,8837,8838,443].map(p=>'LISTEN 0 128 127.0.0.1:'+p+' *:*').join('\n');
  listeners(rows,[plan.gateway],443);
  assert.throws(()=>listeners(rows+'\nLISTEN 0 128 127.0.0.1:80 *:*',[plan.gateway],443));
});
test('16D verifies TLS, isolated sessions, origin, rollback and HTTP recovery',async t=>{
  const fs=require('node:fs'),https=require('node:https'),{once}=require('node:events');
  const root=fs.mkdtempSync(require('node:os').tmpdir()+'/ow-');
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const dir=root+'/etc/firewalla',marker=dir+'/wan-web.enabled',calls=[];
  fs.mkdirSync(dir,{recursive:true}); fs.writeFileSync(marker,'enabled');
  const ctl=(...args)=>calls.push(args.join(' '));
  const src='127.0.0.1/32';
  assert.ok(management.transition(root,plan,src,ctl,(ip,p)=>assert.equal(p,443)));
  assert.ok(!fs.existsSync(marker));
  const key=fs.readFileSync(dir+'/management/dashboard.key'),cert=fs.readFileSync(dir+'/management/dashboard.crt');
  const sid='a'.repeat(64);
  const api=require('node:http').createServer((req,res)=>{
    res.setHeader('Set-Cookie','firewalla_session='+sid+'; Path=/; HttpOnly; SameSite=Strict');
    res.end(req.headers.cookie||'none');
  });
  async function bind(server){
    server.listen(0,plan.gateway);
    await once(server,'listening');
    t.after(()=>{server.close();server.closeAllConnections();});
    return server.address().port;
  }
  const backend=await bind(api);
  const port=await bind(web.listener(web.restricted(plan,src),backend,{key,cert}));
  const get=(headers={},portNumber=port)=>new Promise((resolve,reject)=>{
    https.get({host:plan.gateway,port:portNumber,ca:cert,headers,agent:false},res=>{
      let body='';
      res.on('data',b=>body+=b).on('end',()=>resolve({body,status:res.statusCode,cookie:res.headers['set-cookie']?.[0]}));
    }).on('error',reject);
  });
  const first=await get({cookie:'firewalla_lan_session='+sid});
  assert.equal(first.body,'none');
  assert.equal(first.cookie,'__Host-openwalla='+sid+'; Path=/; HttpOnly; SameSite=Strict; Secure');
  assert.equal((await get({cookie:first.cookie.split(';')[0],origin:'https://127.0.0.1:'+port})).body,'firewalla_session='+sid);
  assert.equal((await get({origin:'http://127.0.0.1:'+port})).status,403);
  assert.equal((await get({host:'127.0.0.1:1'})).status,403);
  const denied=await bind(web.listener(web.restricted(plan,'127.0.0.2/32'),backend,{key,cert}));
  assert.equal((await get({},denied)).status,403);
  assert.throws(()=>management.transition(root,plan,null,ctl,()=>{throw Error('busy');}),/busy/);
  assert.deepEqual(fs.readFileSync(dir+'/management/dashboard.crt'),cert);
  assert.equal(management.transition(root,plan,null,ctl,(ip,p)=>assert.equal(p,80)),null);
  assert.ok(calls.includes('restart firewalla@api.service'));
  assert.ok(!fs.existsSync(dir+'/management/dashboard.key')&&!fs.existsSync(marker));
  assert.ok(!fs.existsSync(root+'/etc/systemd/system/firewalla-lan-web.service.d/management.conf'));
});
