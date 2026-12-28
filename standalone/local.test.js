'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {compile, apply} = require('./policies');
const {discover} = require('./sensors');
const example = require('./policies.example.json');
const mac = '02:00:00:00:00:07';
const lan = {name:'enp2s0', uuid:'lan', subnet:'10.10.0.1/24', ip_address:'10.10.0.1'};

test('FireMain orders device exceptions, device blocks and global policies', () => {
  const plan = compile([...example, {...example[0],disabled:true}]);
  assert.equal(plan.count,3);
  const lines = plan.input.split('\n');
  assert.equal(lines[1],'-F FIREWALLA_POLICY');
  assert.match(lines[2], /192\.0\.2\.5\/32 .*--mac-source 02:00:00:00:00:07 -j RETURN/);
  assert.match(lines[3], /--mac-source .* -j DROP/);
  assert.match(lines[4], /198\.51\.100\.0\/24 .*--dport 443 -j DROP/);
  assert.doesNotMatch(plan.input, /ACCEPT|FORWARD/);
  assert.match(compile([{...example[2],seq:1},example[0]]).input.split('\n')[2], /443/);
});

test('invalid or unsupported policies cannot become broad rules', () => {
  for (const patch of [{scope:[]},{scope:[mac+'\n']},{scope:['ff:ff:ff:ff:ff:ff']},
    {target:'192.0.2.1/24'},{target:'192.0.2.1\nCOMMIT'},{remotePort:0},{protocol:'icmp'},
    {type:'domain'},{direction:'inbound'},{expireTs:10},{action:'accept'}])
    assert.throws(() => compile([{...example[1],...patch}]), /Invalid policy/);
});

test('the same transaction is checked before commit and failure prevents writes', () => {
  const plan = compile([]);
  const calls = [];
  apply(plan, (cmd,args,opts) => calls.push({cmd,args,input:opts.input}));
  assert.equal(calls.length,2);
  assert.ok(calls[0].args.includes('--test'));
  assert.ok(calls.every(c=>c.args.includes('--noflush') && c.input === plan.input));
  let runs = 0;
  assert.throws(()=>apply(plan,()=>{runs++;throw Error('invalid')}), /invalid/);
  assert.equal(runs,1);
});

test('unexpired leases merge with passive neighbors and age without probes', () => {
  const ip = '10.10.0.7';
  const lease = '5000 '+mac+' '+ip+' laptop *';
  const row = {dst:ip,lladdr:mac,state:['REACHABLE']};
  const found = discover(lan,lease,[row],[],100);
  assert.equal(found.length,1);
  assert.equal(found[0].bname,'laptop');
  assert.equal(found[0].status,'recent');
  assert.equal(found[0].ipv4Addr,ip);
  assert.equal(discover(lan,lease,[],[],100)[0].status,'unknown');
  assert.equal(discover(lan,lease,[{...row,state:['STALE']}],found,2000)[0].status,'idle');
  assert.equal(discover(lan,lease,[],found,90000).length,0);
});

test('exclude router, multicast, wrong interface, expired and out-of-LAN observations', () => {
  const neighbors = [{dst:'10.10.0.1'},{dst:'10.10.0.7',dev:'wan'},{dst:'10.10.0.8',lladdr:'ff:ff:ff:ff:ff:ff'},
    {dst:'192.0.2.3'},{dst:'10.10.0.255'}].map(row=>({lladdr:mac,state:['REACHABLE'],...row}));
  assert.deepEqual(discover(lan,'50 '+mac+' 10.10.0.8 old *',neighbors,[],100),[]);
});

test('standalone modules load without Encipher or cloud clients', () => {
  require('./main');
  assert.deepEqual(Object.keys(require.cache).filter(p=>/\/(encipher\/|lib\/Bone\.js|sys\/kickstart\.js)/.test(p)),[]);
});
