'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const {rules, management, secondSession, transaction, apply, down} = require(process.cwd() + '/standalone/hardening');
const profile = require(process.cwd() + '/firerouter/network/ubuntu.example.json');
const ssh = '192.0.2.5 53000 192.0.2.20 2222';
const plan = {ip6tables:rules(profile,ssh,'ip6tables'), iptables:rules(profile,ssh,'iptables')};

test('IPv4 restricts management and DNS while preserving DHCP and local services', () => {
  const lines = plan.iptables;
  assert.equal(lines.at(-1), '-A FIREWALLA_IN -j DROP');
  assert.match(lines[0], /-i lo -j RETURN/);
  assert.match(lines[1], /-i enp1s0 .*--sport 67 --dport 68/);
  assert.match(lines[2], /-i enp2s0 .*--sport 68 --dport 67/);
  assert.match(lines[3], /-s 10.10.0.0\/24 -i enp1s0 -j DROP/);
  assert.match(lines[4], /INVALID -j DROP/);
  assert.match(lines[5], /ESTABLISHED,RELATED -j RETURN/);
  assert.match(lines[6], /-s 192.0.2.5\/32 -i enp1s0 -p tcp .*--dport 2222 .*NEW -j RETURN/);
  const dns = lines.filter(l => l.includes('--dport 53'));
  assert.equal(dns.length,2);
  for (const l of dns) assert.match(l, /-s 10.10.0.0\/24 -d 10.10.0.1\/32 -i enp2s0/);
  assert.doesNotMatch(transaction('iptables', lines), /FORWARD|ACCEPT|8838/);
});

test('IPv6 blocks transit, limits RA to WAN and permits NDP, errors and DHCPv6', () => {
  const body = transaction('ip6tables', plan.ip6tables);
  assert.match(body, /-i enp1s0 .*--sport 547 --dport 546/);
  assert.match(body, /-s fe80::\/10 -i enp1s0 .*--icmpv6-type 134 .*--hl-eq 255/);
  for (const t of [1,2,3,4,135,136]) assert.ok(body.includes('--icmpv6-type ' + t + ' '));
  assert.match(body, /-A FIREWALLA6_FWD -j DROP/);
  assert.match(body, /-I FORWARD 1 -j FIREWALLA6_FWD/);
  assert.doesNotMatch(body, /2222|8838|ACCEPT/);
  assert.equal(plan.ip6tables.at(-1), '-A FIREWALLA6_IN -j DROP');
});

test('reject malformed SSH tuples and invalid interfaces', () => {
  for (const bad of ['',ssh + ' -j ACCEPT',ssh.replace('2222','65536'),ssh.replace('192.0.2.5','::1')])
    assert.throws(() => management(bad));
  assert.throws(() => rules({},ssh,'iptables'));
});

test('both families pass preflight before mutation and reserved chains are protected', () => {
  const calls = [];
  assert.throws(() => apply(plan, () => assert.fail(), (cmd,args) => {
    calls.push(cmd);
    if (cmd === 'iptables') return '-N FIREWALLA_IN\n';
    if (cmd.endsWith('-restore')) assert.ok(args.includes('--test'));
    return '';
  }), /Reserved chain/);
  assert.deepEqual(calls,['ip6tables','ip6tables-restore','iptables']);
});

test('stop after partial failure restores only the applied family', t => {
  const dir = fs.mkdtempSync(os.tmpdir() + '/firewalla-test.') + '/';
  t.after(() => fs.rmSync(dir,{recursive:true}));
  const writes = [];
  const run = (cmd,args,input) => {
    if (!input) return writes.length && cmd === 'ip6tables' ? '-N FIREWALLA6_IN\n-N FIREWALLA6_FWD' : '';
    assert.ok(args.includes('--noflush'));
    if (args.includes('--test')) return;
    if (cmd === 'iptables-restore') throw Error('simulated failure');
    writes.push(input);
  };
  assert.throws(() => apply(plan, tool => fs.writeFileSync(dir + tool,''),run), /simulated/);
  down(run, dir);
  down(run, dir);
  assert.equal(writes.length,2);
  assert.match(writes[1], /-D INPUT -j FIREWALLA6_IN/);
  assert.match(writes[1], /-X FIREWALLA6_FWD/);
  assert.doesNotMatch(writes[1], /-F (INPUT|FORWARD)|-P /);
});

test('confirmation requires a different source port with the same endpoint and client', () => {
  const next = ssh.replace('53000','53001');
  assert.equal(secondSession(ssh,ssh),false);
  assert.equal(secondSession(ssh,next),true);
  for (const value of ['192.0.2.5','192.0.2.20','2222'])
    assert.equal(secondSession(ssh,next.replace(value,value+'1')),false);
});
