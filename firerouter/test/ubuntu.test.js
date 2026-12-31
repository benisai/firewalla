'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {render} = require('../core/ubuntu');
const {apply, rollback} = require('../core/ubuntu-network');
const sample = require('../network/ubuntu.example.json');
const {interfaces} = require('../core/standalone');

test('Gold-style profile renders LAN-only DHCP/DNS and outbound NAT', () => {
  const p = render(sample);
  assert.equal(p.netplan.network.ethernets.enp1s0.dhcp4, true);
  assert.match(p.dnsmasq, /interface=enp2s0\n/);
  assert.match(p.dnsmasq, /dhcp-range=tag:enp2s0,10.10.0.10,10.10.0.250,255.255.255.0,86400/);
  assert.match(p.dnsmasq, /dhcp-option=tag:enp2s0,6,10.10.0.1/);
  assert.doesNotMatch(p.dnsmasq, /home\/pi|enp1s0|%INTERFACE/);
  assert.deepEqual(p.nat, ['-s','10.10.0.0/24','-o','enp1s0','-m','comment','--comment','firewalla-router','-j','MASQUERADE']);
});

test('static WAN with explicit DNS and role reporting', () => {
  const config = structuredClone(sample);
  Object.assign(config.interface.phy.enp1s0, {dhcp:false,ipv4:'192.0.2.4/24',gateway:'192.0.2.1'});
  config.dns.enp2s0 = {nameservers:['192.0.2.53']};
  const p = render(config);
  assert.match(p.dnsmasq, /server=192.0.2.53/);
  const roles = interfaces({enp1s0:[{family:'IPv4',cidr:'192.0.2.4/24'}]}, {wan:p.wan,gateway:'192.0.2.1'});
  assert.equal(roles.enp1s0.config.meta.type,'wan');
  assert.equal(roles.enp1s0.state.gateway,'192.0.2.1');
});

test('rejects malformed or conflicting settings before changes', () => {
  for (const change of [
    c => c.dhcp.enp2s0.range.from = '10.10.0.1',
    c => c.dhcp.enp2s0.range.to = '10.10.1.2',
    c => c.nat.lan_wan.out = 'enp2s0',
    c => c.dns.enp2s0 = {nameservers:['bad\ninterface=lo']},
    c => c.interface.phy.enp1s0.meta.type = 'lan',
    c => c.interface.phy.enp2s0.ipv4 = '10.10.0.1/24\n',
    c => c.interface.phy.enp1s0.ipv4 = '192.0.2.4/24'
  ]) {
    const c = structuredClone(sample);
    change(c);
    assert.throws(() => render(c));
  }
});

function host(failAtNat = false, ip = '192.0.2.4') {
  const log = [], actions = [];
  let configured = false;
  const sys = {
    remember:a => actions.push(a),
    write:file => log.push(file),
    execute(cmd,...args) {
      log.push([cmd,...args].join(' '));
      if (args.includes('-S')) return '-P FORWARD ACCEPT';
      if (cmd === 'sysctl') return '0';
      if (cmd === 'netplan' && args[0] === 'apply') configured = true;
      if (cmd === 'ip') {
        if (args.includes('route')) return '[{"gateway":"192.0.2.1"}]';
        if (!configured) return '[]';
        return JSON.stringify([{addr_info:[{local:args.at(-1)==='enp1s0'?ip:'10.10.0.1',prefixlen:24}]}]);
      }
      if (failAtNat && args.includes('MASQUERADE') && args.includes('-A')) throw Error('NAT failed');
    }
  };
  return {sys,log,undo:()=>rollback(actions,sys.execute,()=>log.push('restored'))};
}

test('guard chain precedes forwarding and rollback reverses only owned rules', () => {
  const {sys,log,undo} = host();
  assert.equal(apply(sample,sys).gateway,'192.0.2.1');
  assert.equal(log.at(-1),'sysctl -w net.ipv4.ip_forward=1');
  const n = log.length;
  assert.deepEqual(undo(),[]);
  assert.equal(log[n],'sysctl -w net.ipv4.ip_forward=0');
  assert.match(log[n+1],/-D POSTROUTING/);
  assert.equal(log.at(-1),'restored');
  assert.deepEqual(log.filter(s=>s.includes(' -F ')), ['iptables -w 5 -t filter -F FIREWALLA_POLICY']);
  const guard = log.findIndex(s=>s.includes('-A FIREWALLA_POLICY -j DROP'));
  const policy = log.findIndex(s=>s.endsWith('-j FIREWALLA_POLICY'));
  const allow = log.findIndex(s=>s.includes('NEW,ESTABLISHED,RELATED'));
  assert.ok(guard >= 0 && guard < policy && policy < allow && allow < n);
});

test('failed NAT and DHCP subnet overlap both roll back without enabling forwarding', () => {
  for (const {sys,log,undo} of [host(true),host(false,'10.10.0.11')]) {
    assert.throws(()=>apply(sample,sys),/overlaps|NAT failed/);
    assert.deepEqual(undo(),[]);
    assert.ok(!log.some(s=>s.endsWith('ip_forward=1')));
    assert.equal(log.at(-1),'restored');
  }
});

test('FireRouter validation runs before Ubuntu changes and preserves the input profile',()=>{
  const config = structuredClone(sample);
  render(config);
  assert.deepEqual(config,sample);
  for (const [edit,expected] of [
    [c=>c.interface.phy.enp1s0.meta.uuid='bad',/uuid/],
    [c=>c.interface.phy.enp1s0.meta.label='invalid\nlabel',/control character/],
    [c=>c.routing.global.default.viaIntf2='bad interface',/viaIntf/],
    [c=>c.routing.global.default.viaIntf2='enp3s0',/one default WAN/],
    [c=>c.dhcp.enp2s0.extraOptions={invalid:'value'},/option code/],
    [c=>c.dhcp.enp2s0.relay={servers:['192.0.2.1']},/relay/],
    [c=>c.interface.phy.enp1s0.ipv4='10.10.0.3/24',/conflicts/]
  ]) {
    const c = structuredClone(sample);
    edit(c);
    const {sys,log} = host();
    assert.throws(()=>apply(c,sys),expected);
    assert.deepEqual(log,[]);
  }
});

test('read-only plugin queries separate configured ports and tolerate missing carrier data',async()=>{
  const {queries} = require('../core/standalone');
  const addr=cidr=>[{family:'IPv4',cidr}];
  const entries=interfaces({eth0:addr('192.0.2.5/24'),eth1:addr('10.10.0.1/24'),other:addr('198.51.100.1/24')},
    {wan:'eth0',lan:'eth1',gateway:'192.0.2.1'});
  const view=queries(entries,async file=>{
    if (!file.includes('/eth0/')) throw Error('no carrier');
    await new Promise(resolve=>setImmediate(resolve));
    return {carrier:'1\n',operstate:'up\n',speed:'1000\n'}[file.split('/').pop()];
  });
  const wans=await view.getWANs();
  assert.deepEqual(Object.keys(wans),['eth0']);
  assert.equal(wans.eth0.state.speed,1000);
  assert.deepEqual(await view.wanLinks(),{eth0:{carrierReady:true,gateway:'192.0.2.1'}});
  assert.deepEqual(Object.keys(await view.getLANs()),['eth1']);
  assert.equal((await view.getInterface('eth1')).state.speed,null);
  assert.equal((await view.getInterface('other',false)).config.meta.type,'unassigned');
  assert.equal(await view.getInterface('absent'),null);
  assert.deepEqual(Object.keys(await view.getInterfaces()),['eth0','eth1','other']);
});

test('WAN probe uses the original success threshold',()=>{
  const {pingPassed}=require('../sensors/wan_probe');
  assert.equal(pingPassed(5,10),true);
  assert.equal(pingPassed(4,10),false);
  assert.equal(pingPassed(5,10,0.75),false);
});

test('original FireRouter default and four-port profiles pass the shared validator',()=>{
  const validate = require('../core/validate_config');
  for (const file of ['default_setup','default_4ports']) {
    const config = structuredClone(require('../network/'+file+'.json'));
    const plugins = Object.keys(config).map(config_path=>({config_path}));
    assert.deepEqual(validate(config,{},{plugins}),[]);
  }
});

test('cold boot without a primary route requires the saved backup MAC, gateway and separate subnet',()=>{
  for (const mode of ['ready','foreign','overlap','unconfigured','missing route']) {
    const {sys}=host();
    const mac='02:00:00:00:00:03';
    if (mode!=='unconfigured') sys.standby={name:'eth3',mac,primary:'enp1s0'};
    const execute=sys.execute;
    sys.execute=(cmd,...args)=>{
      if (cmd==='ip' && args.at(-1)==='enp1s0') return '[]';
      if (cmd==='ip' && args.at(-1)==='eth3') {
        if (args.includes('link')) return JSON.stringify([{address:mode==='foreign'?'other':mac}]);
        if (args.includes('route')) return mode==='missing route'?'[]':'[{"gateway":"192.168.1.1"}]';
        return JSON.stringify([{addr_info:[{local:mode==='overlap'?'10.10.0.9':'192.168.1.5',prefixlen:24}]}]);
      }
      return execute(cmd,...args);
    };
    if (mode==='ready') assert.equal(apply(sample,sys).wan,'enp1s0');
    else assert.throws(()=>apply(sample,sys),/WAN default route/);
  }
});

test('a strict VPN guard failure prevents forwarding and permits normal rollback',()=>{
  const {sys,log,undo}=host();
  sys.prepareVpn=()=>{throw Error('VPN guard unavailable');};
  assert.throws(()=>apply(sample,sys),/VPN guard unavailable/);
  assert.ok(!log.some(s=>s.endsWith('ip_forward=1')));
  assert.deepEqual(undo(),[]);
});
