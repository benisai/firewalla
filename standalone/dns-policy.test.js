'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const root = process.cwd();
const {defaults,edit,check,rules,transaction,install,change,resolver} = require(root+'/standalone/dns-policy');
const {deviceAction,deviceState} = require(root+'/sensor/adblockCore');
const plan = {lan:'enp5s0',network:'10.10.0.0/24',gateway:'10.10.0.1',
  dnsmasq:'port=53\nserver=127.0.0.53\ndhcp-range=ignore\nservers-file=/bad\n'};
const mac = '02:00:00:00:00:AB';
const off = edit(defaults,['device',mac.toLowerCase(),'off']);
const on = edit(defaults,['device',mac,'on']);

test('original Firewalla host states survive a JSON round trip and inherit removes an override',()=>{
  assert.deepEqual([true,false,null].map(deviceState),[1,0,-1]);
  assert.deepEqual([1,0,-1].map(deviceAction),['on','inherit','off']);
  assert.deepEqual(check(JSON.parse(JSON.stringify(off))).devices,{[mac]:-1});
  assert.deepEqual(edit(off,['device',mac,'inherit']),defaults);
  assert.throws(()=>edit(off,['device',mac,'bad']));
  for (const addr of ['01:00:00:00:00:AB','00:00:00:00:00:00',mac+' -j ACCEPT','bad'])
    assert.throws(()=>edit(off,['device',addr,'off']));
  assert.throws(()=>check({...defaults,devices:{[mac]:0}}));
  assert.throws(()=>edit(on,['protect','false']));
});

test('LAN-only DNS selection, exceptions and default are ordered for both transports',()=>{
  for (const [config,first,last] of [[off,1053,53],[edit(on,['default','off']),53,1053]]) {
    const {nat,filter} = rules(plan,config);
    assert.deepEqual(nat.hooks,['udp','tcp'].map(p=>
      'PREROUTING -i enp5s0 -s 10.10.0.0/24 -p '+p+' --dport 53 -j FW_PREROUTING_DNS_DEFAULT'));
    for (const proto of ['tcp','udp']) {
      const lines = nat.lines.filter(l=>l.includes('-p '+proto));
      assert.equal(lines.length,2);
      assert.ok(lines.every(l=>l.includes('--dport 53')));
      assert.ok(lines[0].includes('--mac-source '+mac) && lines[0].endsWith('10.10.0.1:'+first));
      assert.ok(!lines[1].includes('--mac-source') && lines[1].endsWith('10.10.0.1:'+last));
      const gate = filter.lines.filter(l=>l.includes('PLAIN -p '+proto));
      assert.ok(gate.every(l=>l.includes('--ctstate DNAT --ctproto '+proto+' --ctorigdstport 53')));
      assert.ok(gate[0].includes(mac) && gate[0].endsWith(first===1053?'RETURN':'DROP'));
      assert.ok(gate[1].endsWith(last===1053?'RETURN':'DROP'));
    }
    assert.equal(filter.lines.at(-1),'-A FW_DNS_PLAIN -j DROP');
    assert.ok(filter.hooks.slice(0,2).every(h=>h.includes('-d 10.10.0.1') && h.includes('--dport 1053 -g FW_DNS_PLAIN')));
  }
});

test('DNS enforcement and optional encrypted port blocking are independent',()=>{
  const base = rules(plan,defaults);
  assert.equal(base.filter.lines.filter(l=>l.includes('--dport 53 -j DROP')).length,2);
  assert.ok(!base.filter.lines.join(' ').includes('853'));
  const {nat,filter} = rules(plan,edit(edit(off,['protect','off']),['encrypted','on']));
  assert.ok(nat.lines.every(l=>l.includes('-d 10.10.0.1/32')));
  assert.equal(filter.lines.filter(l=>l.includes('--dport 853 -j DROP')).length,2);
  assert.ok(!filter.lines.join(' ').includes('--dport 53 '));
  assert.ok(!filter.lines.join(' ').includes('443'));
});

test('plain resolver listens on the LAN address and inherits only selected upstream servers',()=>{
  const conf = resolver(plan);
  assert.match(conf,/port=1053\nlisten-address=10.10.0.1\nbind-interfaces/);
  assert.match(conf,/server=127.0.0.53/);
  assert.doesNotMatch(conf,/dhcp|servers-file|interface=enp/);
  assert.throws(()=>resolver({...plan,dnsmasq:''}));
});

test('validate both tables before commit and undo only managed rules on failure',()=>{
  for (const [next,old] of [[off,null],[off,on],[null,off]]) {
    const calls=[];
    assert.throws(()=>install(plan,next,old,(input,testOnly)=>{
      calls.push([input,testOnly]);
      if (calls.length===4) throw Error('commit failure');
    }),/commit failure/);
    assert.deepEqual(calls.map(c=>c[1]),[true,true,false,false,false]);
    const first = next?'filter':'nat';
    assert.equal(calls[4][0],transaction(first,rules(plan,old||next)[first],!old?'down':!next?'up':'replace'));
    for (const [input] of calls) {
      assert.doesNotMatch(input,/-[FX] (?:FIREWALLA_|INPUT|FORWARD|PREROUTING)|-P /);
      assert.ok(input.endsWith('COMMIT\n'));
    }
  }
});

test('file error restores the previous live device policy',async()=>{
  const states=[];
  await assert.rejects(change(plan,on,['device',mac,'off'],async()=>{throw Error('disk full');},
    (_,next)=>states.push(next)),/disk full/);
  assert.deepEqual(states,[off,on]);
});
