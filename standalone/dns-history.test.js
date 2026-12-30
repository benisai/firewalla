'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {once}=require('node:events');
const {spawn}=require('node:child_process');
const root=process.cwd()+'/standalone/';
const {decision,publish}=require(root+'native-dns');
const {open}=require(root+'dns-history');
const {editList}=require(root+'adblock');
const plan={network:'10.10.0.0/24',gateway:'10.10.0.1'};
const ts=1798589578;
const log='dnsmasq[29386]: [ACL][Allowed]ts=1798589578 mac=02:00:00:00:00:FA sh=10.10.0.2 sh6= dn=good.ads.test pid=0';
const allow={...decision(log),id:'1',_ts:ts};
const block={...decision(log.replace('Allowed','Blocked').replace('good.ads.test','ads.test lbl=adblock')),id:'2',_ts:ts};
test('native history separates decisions, rejects foreign rows and enforces retention and clear',()=>{
  const db=open(':memory:');
  const batch={checkedAt:ts*1000,gateway:plan.gateway,events:[allow,block,
    {...allow,id:'3',sh:'10.0.0.2'},{...block,id:'4',sh:plan.gateway}]};
  const read=opts=>db.handle({action:'dnsLogs',...opts},ts);
  const collect=()=>db.collect(batch,plan,ts);
  collect();collect();
  assert.equal(read().rows.length,2);
  assert.equal(read({filter:'block'}).rows[0].domain,'ads.test');
  assert.equal(read({search:'GOOD'}).rows[0].action,'allow');
  for (const search of ['10.10.0.2','00:fa']) assert.equal(read({search}).rows.length,2);
  assert.equal(read({device:'10.10.0.3'}).rows.length,0);
  assert.equal(read().days,7);
  assert.throws(()=>read({page:-1}));
  assert.throws(()=>db.handle({action:'dnsRetention',days:-1},ts));
  db.handle({action:'dnsClear'},ts);collect();
  assert.equal(read().rows.length,0);
  batch.events=[{...allow,ts:ts+1}];collect();
  assert.equal(read().rows.length,1);
  db.handle({action:'dnsRetention',days:1},ts+86402);
  assert.equal(read().rows.length,0);
  db.handle({action:'dnsRetention',days:0},ts);collect();
  assert.equal(read().rows.length,0);
  db.close();
});
test('DNS actions move exact overrides, preserve parent exceptions and undo activation errors',async t=>{
  const dir=fs.mkdtempSync('/tmp/fw-list-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.writeFileSync(dir+'/allow.txt','ads.test\n');
  fs.writeFileSync(dir+'/block.txt','');
  const change=(name,fn=async()=>{})=>editList('decide','block',name,dir,fn);
  await assert.rejects(change('sub.ads.test'));
  await assert.rejects(change('ads.test',async()=>{throw Error('failed');}));
  assert.equal(fs.readFileSync(dir+'/allow.txt','utf8'),'ads.test\n');
  await change('ads.test');
  assert.equal(fs.readFileSync(dir+'/allow.txt','utf8'),'');
  assert.equal(fs.readFileSync(dir+'/block.txt','utf8'),'ads.test\n');
});
const binary=process.env.FIREWALLA_TEST_REDIS;
test('private Redis uses Firewalla audit keys and expires both decisions',{skip:!binary,timeout:10000},async t=>{
  const dir=fs.mkdtempSync('/tmp/fw-dns-'),socket=dir+'/audit.sock';
  const server=spawn(binary,['--dir',dir,'--port','0','--unixsocket',socket,'--save','']);
  let client;
  t.after(async()=>{
    client?.end(true);
    if (server.exitCode===null) { const exit=once(server,'exit');server.kill();await exit; }
    fs.rmSync(dir,{recursive:true,force:true});
  });
  for(let i=0;!fs.existsSync(socket);i++) {
    if(i>100) throw Error('Redis startup failed');
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  client=require('redis').createClient({path:socket,enable_offline_queue:false});
  await once(client,'ready');
  assert.deepEqual(await publish(client,[allow,block],ts),[allow,block]);
  assert.equal((await publish(client,[allow],ts)).length,2);
  assert.deepEqual((await require('node:util').promisify(client.keys.bind(client))('audit:*')).sort(),['audit:dns:system','audit:drop:system']);
  assert.deepEqual(await publish(client,[],ts+61),[]);
});
