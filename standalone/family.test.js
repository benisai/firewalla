'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const base=process.cwd()+'/standalone/';
const family=require(base+'family');
const {edit,rules,defaults,check}=require(base+'dns-policy');
const {command}=require(base+'adblock-ui');
const {decision,parse}=require(base+'native-dns');
const {open}=require(base+'dns-history');
const mac='02:00:00:00:00:AB';
const plan={lan:'enp5s0',network:'10.10.0.0/24',gateway:'10.10.0.1',nativeCapable:true,familyCapable:true};
const add=(s,action,mac,value)=>edit(s,command({action,mac,value}));

test('FamilyProtect and SafeSearch are independent, inherited and off by default',()=>{
  assert.equal(family.profile(defaults,mac),0);
  const global=add(defaults,'family','default','on');
  const device=add(global,'safeSearch',mac,'on');
  const exempt=add(device,'family',mac,'off');
  assert.equal(family.profile(device,mac),3);
  assert.equal(family.profile(exempt,mac),2);
  assert.equal(family.profile(exempt,null),1);
  assert.deepEqual(add(exempt,'family',mac,'inherit'),device);
  for (const bad of ['01:00:00:00:00:00',mac+' -j ACCEPT','bad'])
    assert.throws(()=>add(defaults,'safeSearch',bad,'on'));
  assert.throws(()=>add(defaults,'safeSearch','default','inherit'));
  assert.throws(()=>check({...defaults,family:{default:true,devices:{[mac]:0}}}));
});
test('family DNS redirection and encrypted DNS restrictions apply to protected MACs even during native outage',()=>{
  const base=add({...defaults,protect:false},'family',mac,'on');
  for (const filtered of [true,false]) {
    const s=filtered?base:edit(base,['device',mac,'off']);
    for (const native of [false,true]) {
      const {nat,filter}=rules(plan,s,native);
      assert.equal(nat.lines.filter(l=>l.includes(mac)&&l.endsWith(':'+(filtered?1056:1055))&&!l.includes(' -d ')).length,2);
      assert.equal(filter.lines.filter(l=>l.includes(mac)&&l.endsWith('53,853 -j DROP')).length,2);
      assert.equal(filter.lines.filter(l=>l.includes(mac)&&l.startsWith('-A FW_DNS_PLAIN')&&l.endsWith('DROP')).length,2);
      assert.equal(filter.hooks.filter(l=>l.includes('1055:1060')&&l.includes('--ctorigdstport 53')).length,2);
    }
  }
  const exempt=add(add({...defaults,protect:false},'family','default','on'),'family',mac,'off');
  const lines=rules(plan,exempt,true).nat.lines;
  for (const proto of ['tcp','udp']) {
    const skip=lines.findIndex(l=>l.includes('-p '+proto)&&l.includes(mac)&&l.endsWith('-j RETURN'));
    assert.ok(skip>=0 && skip<lines.findIndex(l=>l.includes('-p '+proto)&&l.endsWith(':1056')));
  }
  const legacy=rules({...plan,familyCapable:false},defaults);
  assert.ok(!legacy.filter.chains.includes('FW_DNS_FAMILY'));
});
test('original SafeSearch maps, family Redis priority and ad exemptions cover all six ports',()=>{
  const ips=Object.fromEntries(Object.keys(family.targets()).map(h=>[h,['216.239.38.120']]));
  const ports=new Set();
  for (const mask of [1,2,3]) for (const filtered of [true,false]) {
    const conf=family.config(plan.gateway,mask,filtered,ips);
    ports.add(conf.split('\n')[0]);
    assert.equal(conf.includes('redis-match-uhigh=/fw:family/$family_protect'),!!(mask&1));
    assert.equal(conf.includes('fw:block'),filtered);
    assert.ok(conf.includes('server='+plan.gateway+'#'+(filtered?53:1053)+'\n'));
    assert.equal(conf.includes('cname=www.google.com,forcesafesearch.google.com$safe_search'),!!(mask&2));
    assert.equal(conf.includes('cname=www.youtube.com,restrict.youtube.com$safe_search'),!!(mask&2));
  }
  assert.equal(ports.size,6);
  assert.throws(()=>family.redirects({}));
  assert.throws(()=>family.redirects({...ips,'forcesafesearch.google.com':['10.10.0.1']}));
});
test('adult decisions appear in DNS Logs without increasing ad counters',()=>{
  const line='[ACL][Blocked]ts=1798589578 mac='+mac+' sh=10.10.0.4 sh6= dn=blocked.test lbl=family_protect pid=0';
  const hit=decision(line);
  assert.equal(hit.reason,'family');
  assert.equal(parse(line),undefined);
  const db=open(':memory:');
  db.collect({gateway:plan.gateway,checkedAt:hit.ts*1000,events:[{...hit,id:'123'}]},plan,hit.ts);
  const row=db.handle({action:'dnsLogs',filter:'block'},hit.ts).rows[0];
  assert.equal(row.reason,'family');
  assert.equal(row.action,'block');
  db.close();
});
