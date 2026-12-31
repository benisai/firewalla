'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=process.cwd();
const {plan,validate}=require(root+'/firerouter/core/vlan_lan');
const {transaction,transition}=require(root+'/standalone/routed-lan');
const {check}=require(root+'/standalone/vlans');
const parent='enp5s0',wan='enp4s0';
const vlan=vid=>({vid,name:'LAN '+vid,enabled:true,ipv4:{
  gateway:'10.'+vid+'.0.1',from:'10.'+vid+'.0.100',to:'10.'+vid+'.0.249'}});
const state={parent,revision:1,items:[vlan(20),vlan(30)]};

test('multiple VLAN plans use independent listeners, leases, pools, NAT and policy before forward',()=>{
  const plans=validate(check(state,parent),wan,[{dst:'default'},{dst:'10.10.0.0/24'},{dst:'10.0.5.0/24'}]);
  for (const p of plans) {
    const {vid,lan,network,gateway,dnsmasq,nat}=p;
    assert.equal(lan,'fwv'+vid);
    assert.equal(network,'10.'+vid+'.0.0/24');
    assert.ok(dnsmasq.includes('interface='+lan+'\n'));
    assert.ok(dnsmasq.includes('dhcp-leasefile=/run/firewalla-network/vlan-'+vid+'.leases'));
    assert.ok(dnsmasq.includes('dhcp-range=tag:'+lan+',10.'+vid+'.0.100,10.'+vid+'.0.249,255.255.255.0,86400'));
    for(const option of [3,6]) assert.ok(dnsmasq.includes('dhcp-option=tag:'+lan+','+option+','+gateway));
    assert.deepEqual(nat.slice(0,4),['-s',network,'-o',wan]);
    assert.equal(nat.at(-1),'MASQUERADE');
    const adds=transaction(p,true).split('\n').filter(l=>l.startsWith('-I FIREWALLA_FWD')).reverse();
    assert.equal(adds.length,3);
    assert.ok(adds[0].endsWith('-j FIREWALLA_POLICY'));
    assert.ok(adds[1].includes('-i '+wan+' -o '+lan+' -d '+network+' -m conntrack --ctstate ESTABLISHED,RELATED'));
    assert.ok(adds[2].includes('-i '+lan+' -o '+wan+' -s '+network));
    assert.doesNotMatch(transaction(p,true),/enp5s0|--dport (22|80)\b| -F /);
    for(const line of p.filter) assert.ok(transaction(p,false).includes('-D '+line.join(' ')+'\n'));
    if(process.env.TEST_DNSMASQ) execFileSync(process.env.TEST_DNSMASQ,['--test','--conf-file=-'],{input:dnsmasq});
  }
});

test('reject conflicting addresses, invalid gateways and pools spanning gateways',()=>{
  const v=vlan(20);
  for(const patch of [{gateway:'10.20.0.0'},{gateway:'10.20.0.255'},{gateway:'10.20.0.130'},
    {from:'10.30.0.10'},{from:'10.20.0.251'},{to:'10.20.0.255'},{from:'10.20.0.1\nport=42'},
    {gateway:'8.8.8.8',from:'8.8.8.9',to:'8.8.8.100'}])
    assert.throws(()=>plan({...v,ipv4:{...v.ipv4,...patch}},wan));
  assert.throws(()=>check({...state,items:[v,{...vlan(30),ipv4:v.ipv4}]},parent));
  for(const dst of ['10.0.0.0/8','10.20.0.0/24','10.30.0.128/25','10.30.0.99'])
    assert.throws(()=>validate(state,wan,[{dst}]),/conflict/);
  validate(state,wan,[{dev:'fwv20',dst:'10.20.0.0/24',protocol:'kernel'}]);
});

test('failed DNS activation and failed persistence roll back service and link in order',()=>{
  for (const fail of ['start','persist']) {
    const calls=[];
    const next=vlan(40);
    const ops={start:v=>{calls.push('start '+v.vid);if(fail==='start' && v===next) throw Error('start');},
      stop:v=>calls.push('stop '+v.vid)};
    function apply(before,after,save) {
      calls.push('link');
      try { save(after); } catch(err) {calls.push('undo'); throw err;}
    }
    assert.throws(()=>transition(state,{},20,next,apply,()=>{throw Error('persist');},ops),new RegExp(fail));
    assert.deepEqual(calls,['stop 20','link','start 40','stop 40','undo','start 20']);
  }
});

test('only explicitly routed links become monitored LANs',()=>{
  const {interfaces}=require(root+'/firerouter/core/standalone');
  const input={};
  for (const n of [parent,wan,'fwv20','fwv30','spare']) input[n]=[{family:'IPv4',cidr:'10.0.0.1/24'}];
  const map=interfaces(input,{lan:parent,wan,tagged:['fwv20']});
  assert.deepEqual(Object.values(map).map(i=>i.config.meta.type),['lan','wan','lan','unassigned','unassigned']);
});

test('routing requires the primary input and forwarding hooks and terminal drops',()=>{
  const {guards}=require(root+'/standalone/routed-lan');
  const chains={INPUT:'FIREWALLA_IN',FORWARD:'FIREWALLA_FWD',FIREWALLA_IN:'DROP',FIREWALLA_FWD:'DROP'};
  const simulate=missing=>(cmd,args)=>{
    const name=args.at(-1);
    return '-A '+name+' -j '+(name===missing?'ACCEPT':chains[name])+'\n';
  };
  guards(simulate());
  for (const name of Object.keys(chains)) assert.throws(()=>guards(simulate(name)),/guard/);
});
