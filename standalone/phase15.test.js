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
const vlanVPN=require('./vlan-vpn');
const conf='[Interface]\nAddress = 10.77.0.2/32, fd12::2/128\nDNS = 10.77.0.1\nPrivateKey = '+Buffer.alloc(32,1).toString('base64')+
  '\n[Peer]\nPublicKey = '+Buffer.alloc(32,2).toString('base64')+'\nAllowedIPs = 0.0.0.0/0, ::/0\nEndpoint = 192.0.2.1:51820\n';
test('VLAN WireGuard uses strict declarative profiles and routes both families',()=>{
  const ctx={links:[{lan:'fwv3',network:'10.0.0.0/24'}]};
  const p=vlanVPN.parse(conf,ctx);
  assert.equal(p.v6,'fd12::2');
  assert.equal(p.dns,'10.77.0.1');
  assert.throws(()=>vlanVPN.parse(conf+'PostUp = echo x',ctx));
  assert.throws(()=>vlanVPN.parse(conf.replace(', ::/0',''),ctx));
  const s={dual:true,slot:1,lan:'fwv3',dns:p.dns,strict:true};
  assert.equal(vlanVPN.routes(s).length,4);
  assert.match(vlanVPN.guard(s,true),/dnat ip to 10.77.0.1/);
  assert.match(vlanVPN.guard(s,false),/iifname "fwv3" drop/);
  assert.doesNotMatch(vlanVPN.guard(s,false),/return/);
  assert.equal(vlanVPN.guard({...s,strict:false,dual:false},false),null);
  const spec={lines:['-A FW6_ROUTE -i fwv3 -j FW6_POLICY','-A FW6_ROUTE -j DROP']};
  vlanVPN.ipv6(spec,new Map([[3,{lan:'fwv3',network:'fd33::/64'}]]),[s]);
  assert.match(spec.lines[1],/-o fwout1/);
  assert.equal(spec.lines.at(-1),'-A FW6_ROUTE -j DROP');
});
test('VPN failover moves DNS and routes to the configured peer only, leaving the owning table independent',()=>{
  const s={slot:1,lan:'fwv33',strict:true,dual:true,backup:3,dns:'10.1.0.1',backupDns:'10.3.0.1'};
  assert.equal(vlanVPN.select(s,()=>true).target,1);
  assert.equal(vlanVPN.select(s,n=>n===2),null);
  assert.throws(()=>vlanVPN.select({...s,backup:1},()=>true));
  const alternate=vlanVPN.select(s,n=>n===3);
  assert.match(vlanVPN.guard(alternate,true),/fwout3/);
  assert.match(vlanVPN.guard(alternate,true),/dnat ip to 10.3.0.1/);
  const rows=vlanVPN.routes(alternate);
  assert.ok(rows.every(r=>r.includes('30601')));
  assert.ok(rows.filter(r=>r.includes('route')).every(r=>r.includes('fwout3')));
  const rules=vlanVPN.service(1).rules(s,{links:[{lan:s.lan,network:'10.33.0.0/24'}]});
  assert.equal(rules.filter(row=>row.includes('FIREWALLA_POLICY')).length,2);
  assert.ok(!JSON.stringify(rules).includes('fwout2'));
});
