'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
test('WAN diagnostics distinguish unknown, upstream NAT, carrier NAT and direct IPv4',()=>{
  const {compare}=require('./public-ip');
  assert.match(compare('192.168.0.9','8.8.8.8').message,/double NAT/);
  assert.match(compare('100.127.1.2','8.8.8.8').message,/carrier/);
  assert.match(compare('8.8.8.8','8.8.8.8').message,/No upstream/);
  assert.equal(compare('10.0.0.1','127.0.0.1').address,undefined);
  const {observe}=require('./alerts'),now=Date.now();
  const sample={observedAt:now,publicAddress:'8.8.8.8'};
  const first=observe({},sample,now);
  assert.equal(first.events.length,0);
  const next=observe(first.state,{...sample,publicAddress:'1.1.1.1'},now);
  assert.equal(next.events.length,1);
  assert.equal(observe(next.state,{...sample,publicAddress:'1.1.1.1'},now).events.length,0);
});
test('PPPoE reuses quoted FireRouter template, keeps management default and runs policy before accept',()=>{
  const p=require('./pppoe'),ctx={wan:'eth0',links:[{lan:'eth1',network:'10.0.0.0/24'}]};
  const s=p.validate({wan:'eth0',mtu:'1492'},ctx);
  assert.throws(()=>p.validate({...s,wan:'eth1'},ctx));
  const conf=p.render(s,"a'b",'$&','pppoe.so');
  assert.ok(conf.includes("user 'a\\'b'")&&conf.includes("password '$&'"));
  assert.match(conf,/nodefaultroute/);
  assert.doesNotMatch(conf,/usepeerdns|ktune/);
  assert.throws(()=>p.render(s,'foo','a\nplugin bad','pppoe.so'));
  assert.equal(p.rules(s,ctx)[0].at(-1),'FIREWALLA_POLICY');
});
test('weighted WAN yields to failover on health loss, stale probes and failback delay',()=>{
  const {validate,rows}=require('./balance'),ctx={wan:'eth0',backup:'eth2',links:[{lan:'eth1'}]};
  const s=validate({primary:'3',backup:'1'},ctx);
  const h={primaryOK:true,backupOK:true,name:'eth2',active:'eth0',checkedAt:10,primaryGateway:'10.0.0.1',gateway:'10.1.0.1'};
  const plan=rows(s,h,10);
  assert.match(plan[0].join(' '),/eth0 weight 3 nexthop via 10.1.0.1 dev eth2 weight 1/);
  assert.ok(plan[2].includes('eth1'));
  for (const bad of [{active:'eth2'},{primaryOK:false},{backupOK:false},{checkedAt:-30000}])
    assert.deepEqual(rows(s,{...h,...bad},10),[]);
  assert.throws(()=>validate({...s,backup:0},ctx));
});
test('bridge and bond exclude management, VLAN parents and numbered ports, reject subnet overlap',()=>{
  const p=require('./port-lan'),ctx={wan:'eth0',links:[{lan:'eth1',network:'10.0.0.0/24'}]};
  const links=[0,1,2,3,4,5].map(i=>({ifname:'eth'+i,physical:true,link_type:'ether',addr_info:i===4?[{}]:[],flags:[]}));
  links.push({link:'eth5'});
  assert.deepEqual(p.candidates(ctx,links).map(l=>l.ifname),['eth2','eth3']);
  const s={mode:'802.3ad',first:'eth2',second:'eth3',gateway:'192.168.88.1'};
  assert.equal(p.validate(s,ctx,{},links,[]).members.length,2);
  assert.match(p.plan(s,ctx).dnsmasq,/interface=fwports0/);
  assert.ok(p.create('bridge').includes('stp_state'));
  assert.throws(()=>p.validate({...s,first:'eth0'},ctx,{},links,[]));
  assert.throws(()=>p.validate({...s,gateway:'10.0.0.1'},ctx,{},links,[]));
});
