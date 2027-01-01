'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {gzipSync}=require('node:zlib');
const db=require('./geo-update');
const manifest=(release,sum)=>'<dt>SHA1SUM</dt><dd>'+sum+'</dd><a href="https://download.db-ip.com/free/dbip-country-lite-'+release+'.csv.gz">';
const now=new Date('2027-02-20');
test('daily check skips old releases and rejects incomplete or corrupt input',()=>{
  const sum='0'.repeat(40);
  assert.equal(db.refresh(undefined,()=>manifest('2020-01',sum),now),db.bundled.release);
  assert.throws(()=>db.refresh(undefined,()=>manifest('2027-03',sum),now),/Future/);
  assert.throws(()=>db.manifest(manifest('2027-01',sum).replace('https','http')),/metadata/);
  assert.throws(()=>db.convert(gzipSync('bad'),sum),/checksum/);
  for (const text of ['0.0.0.0,0.255.255.255,ZZ','0.0.0.0,10.0.0.0,US','1.0.0.0,1.1.1.1,US'])
    assert.throws(()=>db.convert(gzipSync(text),db.sha(text,'sha1')),/Incomplete|allocation|coverage/);
});
test('verified release replaces data atomically and falls back on damage',t=>{
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/geo-release-');
  t.after(()=>fs.rmSync(dir,{recursive:true}));
  const {table}=db.load(dir);
  const ip=n=>[n>>>24,n>>>16&255,n>>>8&255,n&255].join('.');
  const rows=[];
  let start=0;
  for (let i=0;i<table.length;i+=10) {
    const a=table.readUInt32BE(i),b=table.readUInt32BE(i+4);
    if (a>start) rows.push([ip(start),ip(a-1),'ZZ'].join(','));
    rows.push([ip(a),ip(b),i?table.toString('ascii',i+8,i+10):'AD'].join(','));
    start=b+1;
  }
  rows.push(ip(start)+',255.255.255.255,ZZ');
  const csv=rows.join('\n'),gz=gzipSync(csv,{level:1}),html=manifest('2027-02',db.sha(csv,'sha1'));
  const get=url=>url.endsWith('.gz')?gz:html;
  assert.equal(db.refresh(dir,get,now),'2027-02');
  assert.equal(db.load(dir).table.toString('ascii',8,10),'AD');
  assert.equal(db.load(dir,db.bundled.digest).release,'2027-01');
  assert.equal(db.refresh(dir,()=>html,now),'2027-02');
  fs.writeFileSync(dir+'/'+fs.readdirSync(dir)[0],'broken');
  assert.equal(db.load(dir).release,'2027-01');
  assert.throws(()=>db.refresh(dir,url=>url.endsWith('.gz')?gzipSync('bad'):html,now),/checksum/);
  assert.equal(db.load(dir).release,'2027-01');
});
