'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs');
const {DatabaseSync}=require('node:sqlite');
const {parse,save,query,guard,logArgs}=require('./blocked');
const {identity,instrument}=require('./rule-stats');
const now=1700000000000;
const rule={uid:'2',action:'block',scope:'firewall',type:'country',target:'CN'};
const allow={...rule,action:'allow'};
const sample=(tag,cursor='1',input='lan0',out='wan0')=>JSON.stringify({__CURSOR:cursor,__REALTIME_TIMESTAMP:now*1000,
  MESSAGE:tag+'IN='+input+' OUT='+out+' MAC=00:01:02:03:04:05:aa:bb:cc:dd:ee:ff:08:00 SRC=10.0.0.8 DST=192.0.2.1 PROTO=TCP SPT=56789 DPT=443 SECRET=unused'});
const parseLines=lines=>parse(lines.join('\n'),{custom:{items:[rule,allow]}},['wan0'],now);
const hit=sample('OWR:'+identity(rule)+' ');
test('ACL samples exclude allow rules, unknown verdicts and raw data',()=>{
  const rows=parseLines([hit,sample('OWR:'+identity(allow)+' '),sample('OWR:ffffffffffffffff '),
    sample('OWB:FIREWALLA_IN:','2','wan0',''),'{',hit.replace('192.0.2.1','garbage'),
    sample('OWB:policy:','3','lan0','lan1'),sample('OWB:FIREWALLA6_IN:','4','lan0','').replace('10.0.0.8','fe80::1').replace('192.0.2.1','fe80::2')]);
  assert.deepEqual(rows.map(r=>r.direction),['outbound','inbound','forwarded','router']);
  assert.equal(rows[0].mac,'AA:BB:CC:DD:EE:FF');
  assert.equal(rows[0].uid,'2');
  assert.equal(rows[1].mac,'');
  assert.doesNotMatch(JSON.stringify(rows),/SECRET|unused/);
});
test('log guards preserve final verdicts and do not stack on retries',()=>{
  const chain='FIREWALLA_IN',rows=['-A '+chain+' -j DROP'];
  const ipt=(op,c,n,...args)=>{
    assert.equal(c,chain);
    if (op==='-S') return rows.join('\n');
    if (op==='-I') return rows.splice(Number(n)-1,0,'-A '+chain+' '+args.join(' '));
    assert.equal(op,'-C');
    assert.deepEqual([n,...args],logArgs(chain));
  };
  guard(chain,ipt);
  guard(chain,ipt);
  assert.equal(rows.length,2);
  assert.match(rows[0],/limit .* -j LOG /);
  rows.push('-A '+chain+' -j RETURN');
  assert.throws(()=>guard(chain,ipt),/terminal/);
  const policy='-A FIREWALLA_POLICY -m mac --mac-source AA:BB:CC:DD:EE:FF -j DROP';
  assert.ok(instrument(policy,true).endsWith('OWB:policy:\n'+policy));
  assert.equal(instrument(policy,false),policy);
});
test('history survives restart, deduplicates overlapping reads and enforces time and size bounds',t=>{
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/ow-drops-'),file=dir+'/history';
  t.after(()=>fs.rmSync(dir,{recursive:true}));
  const db=new DatabaseSync(file);
  const [row]=parseLines([hit]);
  const rows=Array.from({length:10004},(_,i)=>({...row,cursor:String(i)}));
  save(db,rows,now,[]);
  save(db,rows.slice(-50),now,['journal limit']);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM samples').get().n,10000);
  db.close();
  const get=f=>query(f,now,file);
  const page=get({q:'#2 ·',direction:'outbound',device:row.mac});
  assert.equal(page.rows.length,50);
  assert.equal(page.issues,'journal limit');
  assert.equal(page.rows[0].cursor,undefined);
  assert.ok(get({before:page.next}).rows[0].id<page.rows.at(-1).id);
  assert.equal(get({direction:'inbound'}).rows.length,0);
  assert.equal(get({q:"' OR 1=1"}).rows.length,0);
  for (const bad of [{hours:'0'},{direction:'alll'},{before:'-1'},{sql:'x'}]) assert.throws(()=>get(bad),RangeError);
  assert.ok(query({},now+190000,file).stale);
  const reopened=new DatabaseSync(file);
  save(reopened,[],now+31*86400000,[]);
  assert.equal(reopened.prepare('SELECT COUNT(*) n FROM samples').get().n,0);
  reopened.close();
});
