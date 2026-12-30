'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const root=process.cwd()+'/standalone/';
const {parse,commands,config,probe}=require(root+'native-dns');
const {open}=require(root+'adblock-stats');
const {rules,defaults,edit}=require(root+'dns-policy');
const plan={lan:'eth1',gateway:'10.10.0.1',network:'10.10.0.0/24',nativeCapable:true};
const mac='02:00:00:00:00:01';
const line='dnsmasq[123]: [ACL][Blocked]ts=1798574441 mac='+mac+' sh=10.10.0.2 sh6= dn=ads.test lbl=adblock pid=0';

test('native resolver has no DHCP and loads both lists atomically',()=>{
  const conf=config(plan.gateway);
  assert.match(conf,/server=10.10.0.1#53/);
  assert.doesNotMatch(conf,/dhcp/);
  assert.throws(()=>config('0.0.0.0\nport=53'));
  const data=commands('# local\nserver=/ads.test/\nserver=/good.ads.test/#\n');
  for (const s of ['MULTI','fw:block','*.ads.test','fw:allow','*.good.ads.test','EXEC',probe]) assert.ok(data.includes(s));
  assert.throws(()=>commands('server=/bad name/'));
});

test('native records exclude other ACL labels, deduplicate snapshots and stay separate from estimates',()=>{
  const hit=parse(line);
  assert.equal(hit.mac,mac);
  assert.equal(parse(line.replace(mac,'FF:FF:FF:FF:FF:FF')).mac,hit.src);
  for (const bad of ['Allowed','malware','bad name']) assert.equal(parse(line.replace(
    bad==='Allowed'?'Blocked':bad==='malware'?'adblock':'ads.test',bad)),undefined);
  const db=open(':memory:');
  const batch={gateway:plan.gateway,checkedAt:hit.ts*1000,rows:[{...hit,id:'1'},{...hit,id:'2'},
    {...hit,id:'3',src:plan.gateway},{...hit,id:'4',src:'192.0.2.1'}]};
  const collect=()=>db.collect(batch,plan,null,null,0,hit.ts,true);
  collect(); collect();
  assert.equal(db.summary(hit.ts,true).day,2);
  assert.equal(db.summary(hit.ts).week,0);
  db.clear(hit.ts); collect();
  assert.equal(db.summary(hit.ts,true).week,0);
  db.close();
});

test('only filtered DNS is redirected and only LAN DNAT may reach the native listener',()=>{
  const policy=edit(defaults,['device',mac,'off']);
  const native=rules(plan,policy,true);
  assert.deepEqual(native.nat.lines.map(l=>l.split(':').at(-1)),['1053','1054','1053','1054']);
  assert.equal(native.filter.hooks.filter(h=>h.includes('--dport 1054') && h.includes('--ctorigdstport 53')).length,2);
  assert.ok(!rules(plan,policy).nat.lines.join('').includes(':1054'));
});
