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
    assert.ok(conf.includes('redis-match-uhigh=/fw:bypass/$family_bypass'));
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

test('bypass rules follow both Family controls without a global HTTPS block',()=>{
  const capable={...plan,bypassCapable:true};
  const lines=s=>rules(capable,s).filter.lines;
  const jumps=s=>lines(s).filter(l=>l.includes(' -g FW_FAMILY_BYPASS'));
  assert.deepEqual(jumps(defaults),[]);
  for (const type of family.types) {
    const device=add(defaults,type,mac,'on');
    assert.deepEqual(jumps(device),['-A FW_DNS_FORWARD -m mac --mac-source '+mac+' -g FW_FAMILY_BYPASS']);
    const exempt=add(add(defaults,type,'default','on'),type,mac,'off');
    const list=lines(exempt);
    const skip=list.indexOf('-A FW_DNS_FORWARD -m mac --mac-source '+mac+' -j RETURN');
    assert.ok(skip>=0 && skip<list.indexOf('-A FW_DNS_FORWARD -g FW_FAMILY_BYPASS'));
    for (const ip of ['1.0.0.1','8.8.8.8','9.9.9.9']) for (const proto of ['tcp','udp'])
      assert.ok(list.some(l=>l.includes('-d '+ip+'/32 -p '+proto+' ')&&l.endsWith('443,8443 -j DROP')));
    assert.ok(list.filter(l=>l.includes('443')).every(l=>l.includes(' -d ')));
    assert.ok(list.some(l=>l.endsWith('500,1194,1701,2408,4500,51820 -j DROP')));
    assert.ok(list.some(l=>l.endsWith('1194,1723 -j DROP')));
    for (const p of [47,50,51]) assert.ok(list.includes('-A FW_FAMILY_BYPASS -p '+p+' -j DROP'));
    assert.ok(!rules(plan,device).filter.chains.includes('FW_FAMILY_BYPASS'));
  }
});
test('bypass feed handles discovery, rejects malformed updates and keeps an offline baseline',()=>{
  const bypass=require(base+'bypass');
  const text='# Number of entries: 10001\nresolver.arpa\n'+Array.from({length:10000},(_,i)=>i+'.example.org').join('\n');
  const names=bypass.domains(text);
  assert.ok(names.has('resolver.arpa') && names.has('9999.example.org'));
  assert.ok(bypass.domains().has('dns.google'));
  assert.throws(()=>bypass.domains(text.replace('resolver.arpa','bad.arpa')));
  assert.throws(()=>bypass.domains(text.replace('10001','10002')));
  assert.throws(()=>bypass.domains(text+'\nserver=1.2.3.4'));
});
test('bypass decisions are family DNS blocks and never ad hits',()=>{
  const line='[ACL][Blocked]ts=1798589578 mac='+mac+' sh=10.10.0.4 sh6= dn=dns.google lbl=family_bypass pid=0';
  const hit=decision(line);
  assert.equal(hit.reason,'bypass');
  assert.equal(parse(line),undefined);
  const db=open(':memory:');
  db.collect({gateway:plan.gateway,checkedAt:hit.ts*1000,events:[{...hit,id:'456'}]},plan,hit.ts);
  const row=db.handle({action:'dnsLogs',filter:'block'},hit.ts).rows[0];
  assert.equal(row.reason,'bypass');
  assert.equal(row.action,'block');
  db.close();
});
