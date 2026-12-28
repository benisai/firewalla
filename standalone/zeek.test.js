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
  const script = 'source standalone/zeek/setup.sh; die(){ exit 1; }; ip(){ printf "%s" "$1" >/dev/null; printf "%s" "$links"; }; choose_interface auto';
  for (const links of ['1: lo: flags\n','2: eth0: flags\n3: eth1: flags\n'])
    assert.throws(()=>execFileSync('bash',['-c',script],{env:{...process.env,links}}));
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
