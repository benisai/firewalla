'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {join} = require('node:path');
const {tmpdir} = require('node:os');
const {execFileSync} = require('node:child_process');
const {select, prune, health} = require('./zeek/capture');
const {fixture} = require('./zeek/probe');

function directory(t) {
  const dir = fs.mkdtempSync(join(tmpdir(),'zeek-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('capture excludes loopback, wildcard, options, missing and malformed interfaces',()=>{
  const names = ['eth0','enp0s3.2','lo','any','-r','eth0\n'];
  for (const n of names.slice(0,2)) assert.equal(select(n,names),n);
  for (const n of [...names.slice(2),'eth1','']) assert.throws(()=>select(n,names));
});

test('automatic interface selection rejects ambiguous uplinks',()=>{
  const script = 'source standalone/zeek/setup.sh; die(){ echo "$1" >&2; exit 1; }; ip(){ printf "%s" "$links"; }; choose_interface auto';
  for (const links of ['1: lo: flags\n','2: eth0: flags\n3: eth1: flags\n'])
    assert.throws(()=>execFileSync('bash',['-c',script],{stdio:'pipe',env:{...process.env,links}}),/Specify a single interface/);
});

if (process.env.FIREWALLA_TEST_ZEEK) test('packaged Zeek replay keeps DNS and connection logs together',()=>{
  require(process.cwd()+'/standalone/zeek/probe').probe(process.env.FIREWALLA_TEST_ZEEK);
});

test('probe is a bounded offline Ethernet DNS query and response',()=>{
  const pcap = fixture();
  assert.equal(pcap.readUInt32LE(20),1);
  let pos=24;
  for (const answer of [false,true]) {
    const size=pcap.readUInt32LE(pos+8);
    const frame=pcap.subarray(pos+16,pos+16+size);
    assert.equal(frame.readUInt16BE(16),size-14);
    assert.equal(frame.readUInt16BE(38),size-34);
    assert.equal(frame.readUInt16BE(answer ? 34 : 36),53);
    assert.equal(frame.readUInt16BE(42),0xabcd);
    assert.equal(!!(frame[44]&128),answer);
    pos += 16+size;
  }
  assert.equal(pos,pcap.length);
});

test('retention removes expired and oldest rotations without touching active streams',t=>{
  const dir=directory(t), now=Date.now();
  const names=['conn.2025-01-01-00-00-00.log','ssl-26-12-27_01.02.03.log','dns.2026-12-28-00-00-00.log','conn.log'];
  for (const [i,n] of names.entries()) {
    const time = new Date(now-[90000000,30000,10000,0][i]);
    fs.writeFileSync(join(dir,n),'test');
    fs.utimesSync(join(dir,n),time,time);
  }
  assert.equal(prune(dir,now,8),8);
  assert.deepEqual(fs.readdirSync(dir).sort(),names.slice(2).sort());
  assert.equal(prune(dir,now,1),4);
  assert.deepEqual(fs.readdirSync(dir),['conn.log']);
});

test('capture health handles disabled, stale and malformed state',t=>{
  const file=join(directory(t),'status.json');
  assert.equal(health(file),null);
  fs.writeFileSync(file,'{"state":"running","checkedAt":1000}');
  assert.equal(health(file,2000).state,'running');
  assert.equal(health(file,47000).state,'stale');
  fs.writeFileSync(file,'?');
  assert.equal(health(file).state,'unavailable');
});

test('staged hooks match original Firewalla sources',t=>{
  const source=join(__dirname,'..');
  const root=join(source,'platform/all/hooks/before_bro');
  const staged=execFileSync('bash',['standalone/stage.sh','--sources'],{
    cwd:source,encoding:'utf8',env:{...process.env,FIREWALLA_STAGE_PARENT:directory(t)}
  }).trim();
  const policy=fs.readFileSync(join(staged,'standalone/zeek/local.zeek'),'utf8');
  for (const [,name] of policy.matchAll(/^@load \.\/hooks\/(.+)$/gm)) {
    const files=name.endsWith('.zeek') ? [name] : [name+'/__load__.zeek',name+'/main.zeek'];
    for (const f of files) assert.deepEqual(fs.readFileSync(join(staged,'standalone/zeek/hooks',f)),fs.readFileSync(join(root,f)));
  }
});

const {reader,forDevice} = require(process.cwd()+'/standalone/zeek/flows');
function setupFlows(t) {
  const dir = directory(t);
  let now = Date.now();
  const source = reader(dir,'lan0',now/1000-200,()=>now);
  t.after(()=>source.close());
  const device = {ipv4:'10.0.0.2',mac:'00:11:22:33:44:AA'};
  const conn = {uid:'C1',ts:now/1000-120,duration:110,'id.orig_h':device.ipv4,'id.orig_p':4567,
    'id.resp_h':'192.0.2.1','id.resp_p':443,proto:'tcp',orig_bytes:10,resp_bytes:900,
    orig_l2_addr:device.mac.toLowerCase()};
  function add(type,row) {
    fs.appendFileSync(join(dir,type+'.log'),JSON.stringify(row)+'\n');
  }
  return {dir,source,device,conn,add,advance:ms=>{now+=ms;}};
}

test('long connections, final records and late host details merge by UID',t=>{
  const {source,conn,add,device,advance} = setupFlows(t);
  add('conn_long',conn);
  assert.equal(source.poll().rows[0].ongoing,true);
  add('conn',{...conn,orig_bytes:25});
  add('ssl',{uid:conn.uid,ts:conn.ts,server_name:'example.test'});
  add('http',{uid:'Other',ts:conn.ts,host:'unrelated.test'});
  const batch = source.poll();
  const [row] = forDevice(batch,{},device);
  assert.equal(batch.rows.length,1);
  assert.deepEqual([row.host,row.ongoing,row.upload,row.download,row.port],['example.test',false,25,900,443]);
  assert.deepEqual(forDevice(batch,{},{...device,mac:'00:11:22:33:44:BB'}),[]);
  advance(86401000);
  assert.deepEqual(source.poll().rows,[]);
});

test('inbound bytes and ports reverse for the responder and firewall views',t=>{
  const {source,conn,add} = setupFlows(t);
  const device = {ipv4:conn['id.resp_h'],mac:'00:11:22:33:44:BB'};
  add('conn',{...conn,resp_l2_addr:device.mac});
  const batch = source.poll();
  const [row] = forDevice(batch,{},device);
  assert.deepEqual([row.direction,row.upload,row.download,row.devicePort,row.port],['Inbound',900,10,443,4567]);
  assert.deepEqual(forDevice(batch,{ip_address:device.ipv4}),[row]);
});

test('reader tolerates partial and invalid lines and drains old files at rotation',t=>{
  const {dir,source,conn,add} = setupFlows(t);
  const file = join(dir,'conn.log');
  fs.writeFileSync(file,'bad\n'+JSON.stringify(conn));
  assert.equal(source.poll().rows.length,0);
  fs.appendFileSync(file,'\n');
  fs.renameSync(file,file+'.old');
  add('conn',{...conn,uid:'C2'});
  add('conn',{...conn,uid:'C3',orig_bytes:-1});
  add('conn',{...conn,uid:'old',ts:conn.ts-600});
  add('dns',{ts:conn.ts,uid:'C2',query:'flow.test'});
  assert.equal(source.poll().rows.length,2);
  assert.equal(source.poll().rows.find(r=>r.host).host,'flow.test');
});

test('flow snapshot excludes raw HTTP paths and caps the latest device results',async t=>{
  const {load,publish} = require(process.cwd()+'/standalone/zeek/flows');
  const {dir,source,conn,add,device} = setupFlows(t);
  for (let i=0;i<105;i++) add('conn',{...conn,uid:'F'+i,duration:i});
  add('http',{uid:'F104',ts:conn.ts,host:'www.test',uri:'/private'});
  const file = join(dir,'flows.json');
  publish(source.poll(),file);
  assert.equal(fs.statSync(file).mode & 0o777,0o640);
  assert.doesNotMatch(fs.readFileSync(file,'utf8'),/private/);
  const rows = forDevice(await load(file),{},device);
  assert.equal(rows.length,100);
  assert.equal(rows[0].host,'www.test');
  assert.equal(rows.at(-1).duration,5);
});

test('private history survives reopen, replaces long records, pages and expires',t=>{
  const {openHistory} = require(process.cwd()+'/standalone/zeek/history');
  const file = join(directory(t),'flows.sqlite');
  const now = Date.now();
  const intf = {name:'ens18',ip_address:'192.0.2.27'};
  const rows = Array.from({length:103},(_,i)=>({uid:'C'+i,ts:now/1000-500+i,du:1,
    sh:intf.ip_address,dh:'192.0.2.1',sp:[3456],dp:443,pr:'tcp',ob:10,rb:100,ongoing:true}));
  const first = openHistory(file,101);
  first.ingest({rows},intf,[],now);
  first.ingest({rows:[{...rows[102],du:200,rb:900,ongoing:false}]},intf,[],now);
  first.close();
  const db = openHistory(file,101);
  t.after(()=>db.close());
  const page = db.page('self',0,now);
  assert.equal(page.more,true);
  assert.equal(page.flows.length,100);
  assert.equal(page.flows[0].download,900);
  assert.equal(db.page('self',1,now).flows.length,1);
  db.prune(now+86400000);
  assert.deepEqual(db.page('self',0,now).flows,[]);
});

test('BroDetect drops unreliable counters and recovers UDP payload lengths',t=>{
  const {add,source,conn} = setupFlows(t);
  add('conn',{...conn,missed_bytes:5000});
  add('conn',{...conn,uid:'zero',orig_bytes:0,resp_bytes:0});
  add('conn',{...conn,uid:'udp',proto:'udp',orig_bytes:undefined,resp_bytes:undefined,
    orig_ip_bytes:36,resp_ip_bytes:68});
  assert.deepEqual(source.poll().rows.map(c=>[c.uid,c.ob,c.rb]),[['udp',8,40]]);
});

test('DNS hints require matching client, time and unambiguous answers. TLS wins',t=>{
  const {add,source,conn} = setupFlows(t);
  const dns = {...conn,uid:'dns',ts:conn.ts-2,query:'a.test',qtype_name:'A',answers:[conn['id.resp_h']],TTLs:[5]};
  add('dns',dns);
  add('conn_long',conn);
  add('conn',{...conn,uid:'other',orig_l2_addr:'00:11:22:33:44:BB'});
  add('conn',{...conn,uid:'expired',ts:conn.ts+6});
  const rows = source.poll().rows.filter(c=>c.host);
  assert.deepEqual(rows.map(c=>[c.uid,c.host,c.source]),[['C1','a.test','dns-answer']]);
  add('dns',{...dns,uid:'dns2',query:'b.test',ts:conn.ts+1});
  add('conn',{...conn,uid:'shared',ts:conn.ts+2});
  add('ssl',{...conn,server_name:'direct.test'});
  assert.deepEqual(source.poll().rows.filter(c=>c.host).map(c=>c.host),['direct.test']);
});

test('inbound IPv6 deltas cross UTC midnight once across restart and expire',t=>{
  const {openHistory} = require(process.cwd()+'/standalone/zeek/history');
  const file = join(directory(t),'flows.sqlite');
  const midnight = 20000*86400, now = (midnight+60)*1000;
  const intf = {name:'lan0',type:'lan',uuid:'lan'};
  const device = {intf:'lan',mac:'00:11:22:33:44:AA',ipv6Addr:['2001:db8::2']};
  const c = {uid:'C',ts:midnight-100,du:90,sh:'2001:db8::1',dh:device.ipv6Addr[0],
    dmac:device.mac,sp:[443],dp:1234,pr:'tcp',ob:100,rb:20,ongoing:true};
  let db = openHistory(file);
  const ingest = row=>db.ingest({rows:[row]},intf,[device],now);
  ingest(c);
  db.close();
  db = openHistory(file);
  t.after(()=>db.close());
  const final = {...c,du:125,ob:600,rb:50,ongoing:false};
  for (const row of [c,final,c,final,{...final,host:'name.test'}]) ingest(row);
  const {summary} = db.page(device.mac,0,now);
  assert.deepEqual(summary.daily,[
    {start:midnight,upload:30,download:500,connections:0},
    {start:midnight-86400,upload:20,download:100,connections:1}]);
  assert.equal(summary.hourly[1].start,midnight-3600);
  for (const range of [1,24,168,720]) {
    const report=db.chart(device.mac,range,now);
    assert.deepEqual(report.total,{upload:50,download:600});
    assert.deepEqual(report.top.map(row=>({...row})),[{target:device.mac,...report.total}]);
  }
  db.prune(now+2*86400000);
  assert.deepEqual(db.targets(now+2*86400000),[device.mac]);
  db.prune(now+7*86400000);
  assert.deepEqual(db.targets(now+7*86400000),[]);
  assert.deepEqual(db.targets(now+7*86400000,true),[device.mac]);
  assert.deepEqual(db.chart(device.mac,720,now+7*86400000).total,{upload:50,download:600});
});

test('legacy SQLite archive is backfilled exactly once',t=>{
  const {openHistory} = require(process.cwd()+'/standalone/zeek/history');
  const file = join(directory(t),'flows.sqlite');
  const old = new (require('node:sqlite').DatabaseSync)(file);
  old.exec('CREATE TABLE history(target TEXT,identity TEXT,activity REAL,body TEXT,PRIMARY KEY(target,identity))');
  const now = Date.now();
  old.prepare('INSERT INTO history VALUES(?,?,?,?)').run('self','a',now/1000,JSON.stringify({upload:41,download:3}));
  old.close();
  for (let i=0;i<2;i++) {
    const db = openHistory(file);
    assert.equal(db.page('self',0,now).summary.daily[0].upload,41);
    db.close();
  }
});

test('only DNS NXDOMAIN replies become bounded ad block candidates',t=>{
  const {add,conn,source,advance}=setupFlows(t);
  const query={...conn,'id.resp_p':53,trans_id:17,query:'Ads.test.',ts:conn.ts+115};
  for (const rcode of [0,2,3,3,5]) add('dns',{...query,rcode});
  const batch=source.poll();
  assert.deepEqual(batch.negatives.map(e=>e.domain),['ads.test']);
  advance(61000);
  assert.equal(source.poll().negatives.length,0);
});

test('flow retention persists independently of summaries and returns pages to disk',t=>{
  const {openHistory}=require(process.cwd()+'/standalone/zeek/history');
  const file=join(directory(t),'flows.sqlite');
  const day=86400000,now=Date.now(),intf={name:'ens18',ip_address:'192.0.2.27'};
  let db=openHistory(file);
  assert.equal(db.storage().rows,500000);
  assert.equal(db.storage().days,1);
  assert.throws(()=>db.configure({days:0,rows:500000},now));
  db.configure({days:7,rows:100000},now);
  const rows=Array.from({length:1200},(_,i)=>({uid:'C'+i,ts:now/1000-5,du:1,
    sh:intf.ip_address,dh:'192.0.2.1',sp:[3456],dp:443,pr:'tcp',ob:10,rb:100}));
  db.ingest({rows},intf,[],now);
  db.close();
  db=openHistory(file);
  t.after(()=>db.close());
  db.maintain(now+2*day);
  assert.equal(db.storage().count,1200);
  assert.equal(db.storage().rows,100000);
  assert.equal(db.page('self',0,now+2*day).days,7);
  assert.equal(db.page('self',0,now+2*day).flows.length,100);
  db.configure({days:1,rows:500000},now+2*day);
  assert.equal(db.storage().count,0);
  const before=db.storage();
  assert.ok(before.reusable>0);
  if (before.canCompact) {
    db.compact();
    assert.ok(db.storage().bytes<before.bytes);
  }
  assert.equal(db.page('self',0,now+2*day).summary.daily[0].connections,1200);
});

test('scheduled Redis pruning only targets local telemetry in its native score units',async()=>{
  const {cleanTelemetry}=require(process.cwd()+'/sensor/retentionCore');
  const calls=[];
  await cleanTelemetry((...args)=>calls.push(args),40*86400000);
  assert.deepEqual(calls,[
    ['zremrangebyscore','firewalla:standalone:quality:1.1.1.1','-inf',39*86400000],
    ['zremrangebyscore','firewalla:standalone:quality:8.8.8.8','-inf',39*86400000],
    ['zremrangebyscore','firewalla:standalone:speed:results','-inf',10*86400]
  ]);
});

test('interface and VLAN charts persist exact byte deltas without sampling gaps, duplicates or device pollution',t=>{
  const {openHistory,interfaceTarget}=require('./zeek/history');
  const file=join(directory(t),'charts.sqlite');
  let db=openHistory(file);
  t.after(()=>db.close());
  const interfaces=[{name:'wan0',uuid:'uplink',type:'wan'},{name:'fwv12',uuid:'guest',type:'lan'}];
  const now=Date.UTC(2026,11,1,0,1,30);
  function sample(offset,rxBytes,txBytes,index=1) {
    const observedAt=now+offset;
    const links=interfaces.map(({name})=>({name,index,rxBytes,txBytes}));
    db.recordLinks({observedAt,links,interfaces},observedAt);
  }
  sample(-120000,0,0);
  sample(-105000,500,120);
  sample(-105000,500,120);
  sample(-15000,9999,900);
  sample(0,10029,910);
  const [wan,lan]=interfaces.map(interfaceTarget);
  assert.deepEqual(db.chart(wan,1,now).total,{upload:130,download:530});
  assert.deepEqual(db.chart(lan,1,now).total,{download:130,upload:530});
  assert.equal(db.chart(wan,1,now).points.length,2);
  assert.equal(db.chart(wan,24,now).points.length,2);
  assert.deepEqual(db.targets(now),[]);
  db.close();
  db=openHistory(file);
  sample(5000,20000,2000);
  sample(10000,10,12);
  sample(15000,1000,2000,2);
  const day=86400000;
  db.prune(now+8*day);
  assert.equal(db.chart(lan,168,now+8*day).points.length,0);
  const saved=db.chart(wan,720,now+8*day);
  assert.deepEqual(saved.total,{upload:130,download:530});
  assert.deepEqual(saved.top,[]);
  db.prune(now+30*day);
  assert.equal(db.chart(wan,720,now+30*day).points.length,0);
  assert.throws(()=>db.chart(wan,0,now));
});

test('local app matching respects suffixes, original exclusions and traffic direction',()=>{
  const {classify}=require('./apps');
  const flow={direction:'Outbound',port:443,host:'Video.NFLXVIDEO.net.'};
  assert.equal(classify(flow),'netflix');
  for (const patch of [{host:'redirector.googlevideo.com'},{host:'notyoutube.com'},{host:'youtube.com.example.org'},
    {host:'bad..youtube.com'},{host:undefined},{port:53},{service:'dns'},{direction:'Inbound'}])
    assert.equal(classify({...flow,...patch}),'unknown');
});

test('application minutes deduplicate activity and cumulative counters across restart',t=>{
  const {openHistory}=require('./zeek/history');
  const file=join(directory(t),'applications.sqlite');
  const now=Date.UTC(2026,11,1,1,0,30);
  const intf={name:'lan0',type:'lan',uuid:'lan'};
  const clients=['01','02'].map((id,i)=>({mac:'02:00:00:00:00:'+id,intf:'lan',ipv4:'10.0.0.'+(i+2)}));
  const c={uid:'a',ts:now/1000-60,du:1,sh:clients[0].ipv4,smac:clients[0].mac,dp:443,sp:[55000],pr:'tcp',
    dh:'192.0.2.1',host:'www.youtube.com',ob:10,rb:100,ongoing:true};
  const other={...c,uid:'b',sh:clients[1].ipv4,smac:clients[1].mac};
  const parallel={...c,uid:'c',ongoing:false};
  let db=openHistory(file);
  const put=rows=>db.ingest({rows},intf,clients,now);
  put([c,other,parallel]);
  db.close();
  db=openHistory(file);
  t.after(()=>db.close());
  const final={...c,du:50,ongoing:false,rb:450};
  put([final,other,parallel]);
  put([final,other,parallel]);
  for (const range of [1,24,168,720]) {
    const [a]=db.applications(range,null,now).apps;
    assert.equal(a.minutes,3);
    assert.equal(a.connections,3);
    assert.equal(a.download,650);
    assert.equal(a.upload,30);
    assert.equal(a.devices,2);
    assert.equal(a.top[0].target,c.smac);
    assert.equal(db.applications(range,c.smac,now).apps[0].minutes,2);
  }
  db.prune(now+2*86400000);
  assert.equal(db.applications(1,null,now+2*86400000).apps.length,0);
  assert.equal(db.applications(720,null,now+2*86400000).apps[0].minutes,3);
  db.prune(now+31*86400000);
  assert.equal(db.applications(720,null,now+31*86400000).apps.length,0);
});

test('existing device flows populate application reports exactly once',t=>{
  const {openHistory}=require('./zeek/history');
  const file=join(directory(t),'upgrade.sqlite'),now=Date.now();
  const old=new (require('node:sqlite').DatabaseSync)(file);
  old.exec('CREATE TABLE history(target TEXT,identity TEXT,activity REAL,body TEXT,PRIMARY KEY(target,identity))');
  for (const target of ['self','02:00:00:00:00:01']) old.prepare('INSERT INTO history VALUES(?,?,?,?)').run(
    target,'a',now/1000,JSON.stringify({direction:'Outbound',host:'open.spotify.com',upload:50,download:200}));
  old.close();
  for (let i=0;i<2;i++) {
    const db=openHistory(file);
    const [app]=db.applications(24,null,now).apps;
    assert.equal(app.download,200);
    assert.equal(app.name,'Spotify');
    db.close();
  }
});
