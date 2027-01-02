'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const core=require('../firerouter/core/ipv6');
const v6=require('./ipv6');
const plan={wan:'wan0',lan:'lan0',auto:true};
const s={...core.empty,mode:'static',prefix:'2001:db8::/56',vlans:[{vid:20,slot:10}]};
const rule={direction:'in',vid:20,host:'2001:db8:0:a::42',protocol:'tcp',port:443,remote:'2001:db8:ffff::/64'};
const address=(ifname,local,extra={})=>({ifname,addr_info:[{local,prefixlen:64,...extra}]});
const rows=[address('lan0','2001:db8::1'),address('fwv20','2001:db8:0:a::1')];
const nets=core.active(plan,s,rows,()=>true);
test('routing is opt-in, networkd requests PD and static networks use the shared FireRouter allocator',()=>{
  assert.deepEqual(core.files(plan,core.empty),{});
  const [wan,lan,vlan]=Object.values(core.files(plan,{...s,mode:'auto',prefix:''}));
  assert.match(wan,/DHCP=yes.*WithoutRA=solicit.*PrefixDelegationHint=::\/56/s);
  assert.match(lan,/IPv6AcceptRA=no.*UplinkInterface=wan0.*SubnetId=0x0/s);
  assert.match(vlan,/Name=fwv20.*SubnetId=0xa.*Token=::1/s);
  assert.match(Object.values(core.files(plan,s))[2],/Address=2001:db8:0:a::1\/64.*Prefix=2001:db8:0:a::\/64/s);
  assert.equal(require('../firerouter/plugins/interface/sub_prefix')('2001:db8::/32',65535),'2001:db8:0:ffff::/64');
});
test('reject invalid addressing, duplicate IDs and insufficient delegated space',()=>{
  for(const prefix of ['::/0','ff00::/56','fe80::/64','2001:db8::1/56','2001:db8::/64','2001:db8::/56\nDHCP=yes'])
    assert.throws(()=>core.check({...s,prefix},[20]));
  assert.throws(()=>core.check(s,[]));
  for (const slot of [0,-1,256,'10']) assert.throws(()=>core.check({...s,vlans:[{vid:20,slot}]},[20]));
  assert.throws(()=>core.check({...s,vlans:s.vlans.concat({vid:30,slot:10})},[20,30]));
  assert.deepEqual(core.check(s,[20]),s);
});
test('ignore expired, tentative, wrong, absent and unready downstream prefixes',()=>{
  assert.equal(nets.size,2);
  for(const extra of [{tentative:true},{dadfailed:true},{deprecated:true},{preferred_life_time:0},{prefixlen:56}])
    assert.equal(core.active(plan,s,[address('lan0','2001:db8::1',extra)],()=>true).size,0);
  assert.equal(core.active(plan,s,[rows[1]],()=>false).size,0);
  assert.equal(core.active(plan,s,[address('lan0','2001:db8:1::1')],()=>true).size,0);
});
test('only active LAN hosts can receive service rules, never a router or off-link address',()=>{
  const edit=r=>v6.change(s,{...s,rules:[r]},[20],[...nets.values()]);
  assert.equal(edit(rule).revision,1);
  for (const patch of [{vid:0},{host:'2001:db8:0:a::1'},{host:'2001:db8:0:a::'},{protocol:'all'},{port:0},
    {port:65536},{port:'443'},{remote:'::/0'},{target:'ACCEPT'}]) assert.throws(()=>edit({...rule,...patch}));
  assert.throws(()=>v6.change(s,{...s,revision:2},[20],[]));
});
test('stateful forwarding defaults closed, scopes pinholes and mirrors MAC controls before acceptance',()=>{
  const policy=require('./policies').combined([],['02:00:00:00:00:01'],{'02:00:00:00:00:02':true}).input;
  const render=(active=nets,up=true)=>v6.firewall(plan,{...s,rules:[rule,{...rule,direction:'out'}]},active,[],policy,
    {family:{default:true,devices:{'02:00:00:00:00:03':-1}}},up).lines.join('\n');
  const all=render();
  assert.match(all,/FW6_POLICY .*02:00:00:00:00:01 -j DROP/);
  assert.match(all,/FW6_POLICY .*02:00:00:00:00:02 -j DROP/);
  assert.match(all,/FW6_FAMILY .*03 -j RETURN\n-A FW6_FAMILY -j DROP/);
  assert.match(all,/FW6_ROUTE -s 2001:db8:ffff::\/64 -d 2001:db8:0:a::42\/128 -i wan0 -o fwv20 .*443 .*ORIGINAL .*NEW,ESTABLISHED -j ACCEPT/);
  assert.match(all,/-i fwv20 -o wan0 .*443 -j DROP/);
  assert.match(all,/--ctdir REPLY --ctstate ESTABLISHED,RELATED -j ACCEPT/);
  assert.match(all,/--dports 53,853 -j DROP/);
  assert.match(all,/FW6_ROUTE -j DROP$/);
  assert.doesNotMatch(render(new Map()),/FW6_ROUTE .*ACCEPT/);
  assert.doesNotMatch(render(nets,false),/FW6_ROUTE .*ACCEPT/);
  assert.doesNotMatch(all,/-i lan0 -o fwv20/);
});
test('inter-LAN grants are directional and support ICMPv6, TCP, UDP and all',()=>{
  const access=['icmp','tcp','udp','all'].map(protocol=>({from:0,to:20,protocol,port:['tcp','udp'].includes(protocol)?8080:null}));
  const lines=v6.firewall(plan,s,nets,access,'',{},false).lines.join('\n');
  assert.match(lines,/-i lan0 -o fwv20 .*--icmpv6-type 128 .*ORIGINAL -j ACCEPT/);
  assert.match(lines,/-i fwv20 -o lan0 .*--sport 8080 .*REPLY -j ACCEPT/);
  assert.doesNotMatch(lines,/-i fwv20 -o lan0 .*ORIGINAL/);
});
test('test transaction failure prevents commit',()=>{
  const calls=[];
  assert.throws(()=>v6.restore('test',(cmd,args)=>{calls.push(args);throw Error('invalid');}));
  assert.equal(calls.length,1);
  assert.ok(calls[0].includes('--test'));
});

test('optional RDNSS only opens link-local DNS on participating LANs and checks family first',()=>{
  const enabled={...s,dns:true};
  assert.match(Object.values(core.files(plan,enabled))[1],/EmitDNS=yes\nDNS=_link_local/);
  const lines=v6.firewall(plan,enabled,nets,[],'',{},true).lines;
  const dns=lines.filter(l=>l.startsWith('-A FW6_HOST')&&l.includes('--dport 53'));
  assert.equal(dns.length,16);
  for (let i=0;i<dns.length;i+=2) {
    assert.match(dns[i],/-i (fwv20|lan0) .* -d fe80::\/10 .* -j FW6_FAMILY$/);
    assert.equal(dns[i+1],dns[i].replace('FW6_FAMILY','ACCEPT'));
  }
  assert.ok(!v6.firewall(plan,s,nets,[],'',{},true).lines.some(l=>l.includes('--dport 53')));
});
test('domain and application blocks retain protected groups on IPv4 during GeoIP upgrades',()=>{
  const mac='02:00:00:00:00:01';
  const groups={items:[{uid:'2',members:[mac]}]};
  const rules=type=>v6.restricted({custom:{items:[{type,action:'block',scope:'tag:2'}]},groups});
  assert.deepEqual(rules('domain'),['-A FW6_POLICY -m mac --mac-source '+mac+' -j DROP']);
  assert.deepEqual(rules('country'),rules('domain'));
  assert.deepEqual(rules('port'),[]);
  assert.deepEqual(rules('ip'),[]);
});

test('optional static WAN keeps IPv4, accepts an on-link next hop and rejects overlap',()=>{
  const manual={...s,wanAddress:'2001:db8:1::2/64',wanGateway:'fe80::1'};
  const wan=Object.values(core.files(plan,core.check(manual,[20])))[0];
  assert.match(wan,/IPv6AcceptRA=no.*DHCP=ipv4.*Address=2001:db8:1::2\/64.*Destination=::\/0.*Gateway=fe80::1/s);
  assert.throws(()=>core.check({...manual,wanAddress:'2001:db8::2/64'},[20]));
  assert.throws(()=>core.check({...manual,wanGateway:'2001:db8:2::1'},[20]));
  assert.throws(()=>core.check({...manual,wanAddress:'2001:db8:1::2/64\nDNS=::1'},[20]));
});

test('IPv6 Geo-Blocking translates ordered sets, tags both directions and never widens a client inbound rule',()=>{
  const custom=require('./custom-rules'),stats=require('./rule-stats');
  const mac='02:00:00:00:00:01';
  const all={uid:'1',type:'country',scope:'firewall',action:'block',target:'US',direction:'bidirection',disabled:false,protocol:'any',port:''};
  const scoped={...all,uid:'2',type:'region',scope:'tag:1',target:'europe'};
  const status={custom:{revision:1,items:[all,scoped]},groups:{items:[{uid:'1',members:[mac]}]},geoData:custom.geo.info()};
  status.geoVersion=status.geoData.digest;
  const compiled=custom.expand(status.custom,status.groups,{},()=>true,true).join('\n');
  const build=input=>v6.firewall(plan,{...s,rules:[rule]},nets,[],input,{},true,status).lines;
  const lines=build(compiled);
  const name=r=>custom.geo.setName(r,status.geoData.digest6,true);
  const tag=r=>'ow_'+stats.identity(r);
  assert.equal(lines.filter(l=>l.includes(tag(all))).length,3);
  assert.equal(lines.filter(l=>l.includes(tag(scoped))).length,1);
  assert.equal(lines[0],'-A FW6_POLICY -m mac --mac-source '+mac+' -m set --match-set '+name(scoped)+' dst -m comment --comment '+tag(scoped)+' -j DROP');
  assert.ok(lines[1].includes(name(all)+' dst'));
  for (const chain of ['FW6_HOST','FW6_ROUTE']) {
    const i=lines.findIndex(l=>l.startsWith('-A '+chain+' -i wan0')&&l.includes(name(all)+' src'));
    assert.ok(i>=0);
    if (chain==='FW6_HOST') for (const match of ['-p udp --sport 547 --dport 546','-p ipv6-icmp'])
      assert.ok(lines.slice(0,i).includes('-A FW6_HOST -i wan0 '+match+' -j RETURN'));
    assert.match(lines[i],/--ctdir ORIGINAL --ctstate NEW .* -j DROP$/);
    assert.ok(i<lines.findIndex(l=>l.includes('--dport 443')&&l.endsWith('ACCEPT')));
  }
  assert.deepEqual(build(stats.instrument(compiled,true)),lines);
  assert.throws(()=>build(compiled.replace('country_US','country_CA')),/Unexpected geographic/);
  all.disabled=true;
  scoped.direction='inbound';
  assert.ok(!build('').some(l=>l.includes('fw_geo6_')));
});
