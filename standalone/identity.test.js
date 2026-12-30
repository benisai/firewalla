'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {tmpdir}=require('node:os');
const {identify,vendorIndex,nameHint}=require(process.cwd()+'/standalone/identity');
const {userAgentDetect,isPrivateMacAddress}=require(process.cwd()+'/sensor/detectionCore');
const {openHistory}=require(process.cwd()+'/standalone/zeek/history');
const {reader}=require(process.cwd()+'/standalone/zeek/flows');
const mac='9A:63:09:A7:40:F4',ip='10.10.0.237';
const agent='Mozilla/5.0 (Linux; Android 14; Pixel 9a Build/AB123) AppleWebKit/537.36 Chrome/118.0 Mobile Safari/537.36';

test('longest vendor match, private MAC exclusion and local device names',()=>{
  const lookup=vendorIndex('# Example\nE4956E Example\nE4956E4 Board\n9A6309 Incorrect\n');
  assert.equal(lookup('e4:95:6e:41:1f:b6'),'Board');
  assert.equal(lookup(mac),undefined);
  assert.ok(isPrivateMacAddress(mac));
  const pixel=identify({mac,bname:'Pixel-9a'},[],()=>assert.fail('private lookup'));
  assert.deepEqual(pixel.detect,{model:'Pixel 9a',brand:'Google',os:'Android',type:'phone'});
  assert.equal(identify({mac,name:'iPhone'},[],lookup).detect.type,undefined);
  assert.equal(nameHint('GL-AR300M').brand,'GL.iNet');
  assert.equal(nameHint('living-room-Pixel-Tablet').type,'tablet');
  assert.deepEqual(nameHint('unfamiliar'),{});
});

test('reuse Firewalla user agent voting and suppress contradictory client guesses',()=>{
  const sample=type=>({device:{type}});
  assert.equal(userAgentDetect(['tablet','phablet','smartphone'].map(sample)).type,'phone');
  assert.equal(userAgentDetect(['tv','phone','computer','tablet'].map(sample)).type,'router');
  const mixed=identify({mac,bname:'Pixel-9a'},[{source:'dhcp',hint:{os:'Windows'}}]);
  assert.ok(mixed.fingerprint.conflict);
  assert.deepEqual(mixed.detect,{});
});

test('Zeek DHCP and HTTP hints require matching local ownership, expire and omit raw identifiers',t=>{
  const dir=fs.mkdtempSync(tmpdir()+'/identity.');
  const now=Date.now(),ts=now/1000-20;
  const source=reader(dir,'lan0',ts-5,()=>now);
  const file=dir+'/history.sqlite';
  let db=openHistory(file);
  t.after(()=>{source.close();db.close();fs.rmSync(dir,{recursive:true,force:true});});
  function add(type,row) {fs.appendFileSync(dir+'/'+type+'.log',JSON.stringify({ts,...row})+'\n');}
  add('dhcp',{mac,assigned_addr:ip,client_software:'android-dhcp-14',client_message:'sensitive'});
  add('http',{uid:'U','id.orig_h':ip,user_agent:agent,uri:'/sensitive'});
  assert.equal(source.poll().fingerprints.length,1);
  const conn={uid:'U',duration:10,'id.orig_h':ip,'id.resp_h':'1.1.1.1','id.orig_p':5555,'id.resp_p':80,
    proto:'tcp',orig_bytes:100,resp_bytes:80,orig_l2_addr:mac.toLowerCase()};
  add('conn',conn);
  add('http',{uid:'other','id.orig_h':'10.10.0.55',user_agent:agent});
  add('conn',{...conn,uid:'other'});
  const batch=source.poll();
  assert.equal(batch.fingerprints.length,2);
  assert.doesNotMatch(JSON.stringify(batch),/Mozilla|AB123|sensitive|android-dhcp/);
  const lan={name:'lan0',uuid:'one',type:'lan'};
  const d={mac,ipv4:ip,intf:'one'};
  db.ingest(batch,{...lan,type:'wan'},[d],now);
  db.ingest(batch,lan,[{...d,mac:'02:00:00:00:00:01'}],now);
  assert.deepEqual(db.fingerprints(mac,now),[]);
  db.ingest(batch,lan,[d],now);
  db.ingest(batch,lan,[d],now);
  db.close();
  db=openHistory(file);
  const hints=db.fingerprints(mac,now);
  assert.equal(hints.length,2);
  assert.equal(identify(d,hints).detect.model,'Pixel 9a');
  db.prune(now+8*86400000);
  assert.deepEqual(db.fingerprints(mac,now),[]);
});
