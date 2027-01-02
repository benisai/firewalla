'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const clock=require('./lan-time'),ctx={wan:'wan0',links:[{lan:'lan0',gateway:'10.0.0.1',network:'10.0.0.0/24'},
  {lan:'fwv30',gateway:'10.30.0.1',network:'10.30.0.0/24',vid:30}]};
test('NTP redirect requires a synchronized matching LAN source and falls back to gateway only',()=>{
  const values={lan:'lan0',source:'pool.ntp.org',redirect:true};
  const live=clock.health(values,'',()=> 'Stratum : 3\nLeap status : Normal');
  assert.throws(()=>clock.validate(values,ctx,{},live));
  const s=clock.validate(values,ctx,values,live);
  assert.ok(clock.rules(s,ctx,{} )[1].includes('10.0.0.1'));
  assert.ok(!clock.rules(s,ctx,live)[1].includes('10.0.0.1'));
  assert.throws(()=>clock.validate({...values,lan:'wan0'},ctx,values,live));
  assert.throws(()=>clock.validate({...values,source:'a\nb'},ctx,values,live));
});
test('Bonjour reflects a selected pair only and never forwards service traffic',()=>{
  const mdns=require('./lan-mdns'),s={lan:'lan0',other:'fwv30'};
  const conf=mdns.render(s,ctx);
  assert.match(conf,/allow-interfaces=lan0,fwv30/);
  assert.match(conf,/enable-reflector=yes/);
  assert.doesNotMatch(conf,/wan0|use-ipv6=yes|#ENABLED_INTERFACES#/);
  assert.throws(()=>mdns.validate({...s,other:'lan0'},ctx));
  assert.throws(()=>mdns.validate({...s,other:'wan0'},ctx));
  const rules=mdns.rules(s,ctx);
  assert.equal(rules.length,2);
  assert.ok(rules.every(r=>r[1]==='FIREWALLA_IN'&&r.includes('5353')&&r.includes('255')));
});
test('IPTV restricts provider, multicast prefix, downstream and control messages',()=>{
  const proxy=require('./iptv'),s={wan:'wan0',lan:'fwv30',source:'192.0.2.0/24',groups:'239.7.0.0/16'};
  const conf=proxy.render(s,ctx,['wan0','fwv30','lan0','wlan0']);
  assert.match(conf,/phyint lan0 disabled/);
  assert.match(conf,/phyint wlan0 disabled/);
  assert.match(conf,/altnet 192.0.2.0\/24/);
  const rows=proxy.rules(s,ctx);
  assert.ok(rows.slice(0,2).every(r=>r.includes('--ttl-eq')));
  assert.equal(rows[2].join(' '),'filter FIREWALLA_FWD -i wan0 -o fwv30 -s 192.0.2.0/24 -d 239.7.0.0/16 -p udp -j ACCEPT');
  for (const invalid of [{source:'10.30.0.0/24'},{source:'0.0.0.0/0'},{groups:'224.0.0.0/4'},
    {groups:'239.7.0.2/16'},{wan:'lan0'},{lan:'wan0'}]) assert.throws(()=>proxy.validate({...s,...invalid},ctx));
});
test('guest pilot restricts both directions and expires grants at the earlier of lease or time limit',()=>{
  const guest=require('./guest');
  const s=guest.validate({lan:'fwv30',minutes:'15'},ctx);
  const rules=guest.guard(ctx.links[1],ctx.wan);
  assert.match(rules,/ether saddr \. ip saddr @guests return/);
  assert.match(rules,/oifname "fwv30" drop/);
  assert.match(rules,/tcp dport 80 redirect to :8890/);
  assert.doesNotMatch(rules,/443/);
  assert.throws(()=>guest.validate({lan:'lan0',minutes:'10'},ctx));
  const mac='02:00:00:00:00:01',ip='10.30.0.5',lease='1500 '+mac+' '+ip+' test *';
  assert.match(guest.grant(ip,mac,lease,s,1000000),/timeout 500s/);
  assert.match(guest.grant(ip,mac,lease,s,100000),/timeout 900s/);
  assert.throws(()=>guest.grant(ip,mac,lease,s,1500000));
  assert.throws(()=>guest.grant(ip,'02:00:00:00:00:02',lease,s,1000000));
});
const radius=require('./radius-local');
const mac='02:00:00:00:00:AA', settings={lan:'lan0',nas:'10.0.0.2',user:'staff',stations:mac,group:'1'};
const groups={revision:2,items:[{uid:'1',name:'Staff',members:[],blocked:true,schedule:null}]};
const context={...ctx,groups:groups.items};
test('RADIUS binds one LAN and NAS, requires PAP with authenticated messages and hides credentials',()=>{
  const credentials={secret:'a'.repeat(48),password:'b'.repeat(48)};
  const conf=radius.render(settings,context,credentials);
  assert.match(conf,/require_message_authenticator = yes/);
  assert.match(conf,/ipaddr = 10\.0\.0\.1\n +port = 1812/);
  assert.match(conf,/Auth-Type PAP/);
  assert.match(conf,/post-auth \{\s+enroll/);
  assert.ok(!JSON.stringify(radius.form(context)).includes(credentials.secret));
  assert.deepEqual(radius.rules(settings,context),[['filter','FIREWALLA_IN','-i','lan0','-s','10.0.0.2','-d','10.0.0.1','-p','udp','--dport','1812','-j','RETURN']]);
  for (const invalid of [{lan:'wan0'},{nas:'10.30.0.2'},{nas:'10.0.0.1'},{stations:'*'},{user:'"\naccept'},{group:'2'}])
    assert.throws(()=>radius.render({...settings,...invalid},context,credentials));
});
test('RADIUS enrollment preserves group policy, is idempotent and rejects unknown stations and policy failure',()=>{
  const s={...settings,enabled:true};
  let next;
  assert.ok(radius.enroll(s,mac,groups,({group})=>{
    next=require('./groups').change(groups,group);
    return {groups:next};
  }).assigned);
  assert.equal(next.items[0].blocked,true);
  assert.deepEqual(next.items[0].members,[mac]);
  assert.ok(radius.enroll(s,mac,next,()=>assert.fail()).assigned);
  assert.throws(()=>radius.enroll(s,mac,groups,()=>({error:'failed'})));
  assert.throws(()=>radius.enroll(s,'02:00:00:00:00:01',groups,()=>({groups:next})));
  assert.throws(()=>radius.enroll(settings,mac,groups,()=>({groups:next})));
});
