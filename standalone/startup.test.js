'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {interfaces} = require('../firerouter/core/standalone');
const networkInfo = require('../net2/networkInfo');

test('observation preserves address families and ignores loopback', async () => {
  const source = {
    lo: [{internal: true, cidr: '127.0.0.1/8'}],
    enp1s0: [{family: 'IPv4', cidr: '192.0.2.7/24'}, {family: 'IPv6', cidr: '2001:db8::1/64'}]
  };
  const map = interfaces(source);
  const result = await networkInfo({intfNameMap: map, mode: 'observe', dhcpMode: 'dhcp'});
  assert.equal(result.length, 1);
  assert.equal(result[0].ip_address, '192.0.2.7');
  assert.equal(result[0].netmask, '255.255.255.0');
  assert.deepEqual(result[0].ip6_subnets, ['2001:db8::1/64']);
  assert.equal(result[0].uuid, interfaces(source).enp1s0.config.meta.uuid);
  assert.equal(result[0].type, 'unassigned');
});

test('appliance DHCP mode still resolves the gateway and calls the writer', async () => {
  const map = interfaces({eth0:[{family:'IPv4', cidr:'192.0.2.5/24'}]});
  map.eth0.config.meta.type = 'wan';
  map.eth0.state.gateway = '192.0.2.1';
  const written = [];
  const result = await networkInfo({intfNameMap: map, mode:'dhcp', dhcpMode:'dhcp',
    layer2:{getMACAsync: async () => '02:00:00:00:00:01'},
    onInterface: (name, info) => written.push(info)});
  assert.deepEqual(written, result);
  assert.equal(result[0].type, 'lan');
  assert.equal(result[0].gatewayMac, '02:00:00:00:00:01');
});

test('packaged Ubuntu platform and SysManager work without appliance services',t=>{
  const fs=require('node:fs');
  const {execFileSync}=require('node:child_process');
  // Test the actual installer payload, including its extracted local data and
  // segmentation modules. A checkout falls back to the appliance config.
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/firewalla-stage-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const cwd=execFileSync('bash',['standalone/stage.sh','--sources'],{
    env:{...process.env,FIREWALLA_STAGE_PARENT:dir},encoding:'utf8'
  }).trim();
  execFileSync(process.execPath,['--no-addons','standalone/check-runtime.js'],{
    cwd,env:{...process.env,FIREWALLA_STANDALONE:'1'},timeout:5000
  });
});

test('all five standalone services start with loopback TCP only and recover from router delay',
  {timeout: 14000}, async t => {
    // RESP stub on an ephemeral loopback port. Never touch a developer database.
    const fs = require('node:fs');
    const dir = fs.mkdtempSync(require('node:os').tmpdir()+'/offline-');
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    fs.writeFileSync(dir+'/admin.sha256','a'.repeat(64));
    let stopping = false;
    const server = net.createServer(socket => {
      // Killed workers can reset a socket while a final stub reply is pending.
      socket.on('error',err=>{
        if (!stopping || err.code !== 'ECONNRESET') throw err;
      });
      let buffer = '';
      socket.on('data', chunk => {
        buffer += chunk;
        while (buffer.includes('\r\n')) {
          const lines = buffer.split('\r\n');
          const count = Number(lines[0].slice(1));
          if (lines.length < count * 2 + 2) return;
          const args = lines.slice(1, 1 + 2 * count).filter((_, i) => i % 2);
          buffer = lines.slice(1 + count * 2).join('\r\n');
          if (args[0].toLowerCase() === 'info') socket.write('$0\r\n\r\n');
          else {
            server.emit('command', args);
            socket.write(args[0].toLowerCase()==='get'?'$-1\r\n':'+OK\r\n');
          }
        }
      });
    });
    server.listen(0, '127.0.0.1');
    t.after(() => { stopping = true; server.close(); });
    await once(server, 'listening');
    function launch(role, port) {
      const child = spawn('bash', ['standalone/start.sh', role], {
        env: {...process.env, FIREWALLA_API_PORT:'0', CREDENTIALS_DIRECTORY:dir, STATE_DIRECTORY:dir,
          NODE_OPTIONS:'--require "'+require.resolve('./offline-guard.cjs')+'"',
          FIREWALLA_ROUTER_PORT:String(port), FIREWALLA_REDIS_PORT:String(server.address().port)},
        stdio:['ignore','pipe','pipe']
      });
      t.after(() => child.kill());
      return child;
    }
    const router = launch('router', 0);
    const [line] = await once(router.stdout, 'data');
    const port = Number(line.toString().match(/127\.0\.0\.1:(\d+)/)[1]);
    const url = 'http://127.0.0.1:' + port + '/v1/config/';
    assert.equal((await fetch(url+'set', {method:'POST'})).status, 404);
    const observed = await (await fetch(url+'interfaces')).json();
    for (const path of ['wans','lans','wan/links']) {
      const response = await fetch(url+path);
      assert.equal(response.status,200);
      assert.equal(typeof (await response.json()),'object');
      assert.equal((await fetch(url+path,{method:'POST'})).status,404);
    }
    const exited = once(router, 'exit');
    router.kill();
    await exited;
    const main = launch('main', port);
    assert.match(String((await once(main.stderr, 'data'))[0]), /waiting for local services/);
    const restarted = launch('router', port);
    await once(restarted.stdout, 'data');
    const output = once(main.stdout, 'data');
    const [[cmd, key, ttl, value]] = await once(server, 'command');
    assert.deepEqual([cmd.toLowerCase(), key, ttl], ['setex','firewalla:standalone:network','45']);
    assert.deepEqual(JSON.parse(value).interfaces.map(i => i.name), Object.keys(observed));
    assert.equal(JSON.parse(value).platform,'ubuntu');
    assert.ok(Array.isArray(JSON.parse(value).devices));
    const beats = new Set();
    const ready = new Promise(resolve=>server.on('command',([cmd,key])=>{
      if (cmd.toLowerCase()==='setex' && key.endsWith(':alive')) beats.add(key);
      if (beats.size===2) resolve();
    }));
    const monitor = launch('monitor',port);
    const speed = launch('speed',port);
    const api = launch('api',port);
    const [apiLine] = await once(api.stdout,'data');
    const address = apiLine.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    assert.equal((await fetch(address+'/v1/system/status')).status,401);
    await ready;
    for (const child of [main,restarted,monitor,speed,api]) assert.equal(child.exitCode,null);
    assert.match(String((await output)[0]), /FireMain observing/);
  });

test('preflight reports both ports, management and default route without exposing public addresses',()=>{
  const {execFileSync} = require('node:child_process');
  const out = execFileSync('python3',['-IB','-c',`
import runpy
inventory = runpy.run_path('standalone/preflight.py')['inventory']
inventory([dict(ifname='eth0',operstate='UP',addr_info=[dict(family='inet',local='192.168.1.12',prefixlen=24,dynamic=True)]),
           dict(ifname='eth1',operstate='DOWN',addr_info=[]),
           dict(ifname='vpn',addr_info=[dict(family='inet',local='203.0.113.9',prefixlen=32)])],
          [dict(dev='eth0')], '203.0.113.10 1234 192.168.1.12 22')
`],{encoding:'utf8'});
  assert.match(out,/eth0 UP .*SSH.*192\.168\.1\.12\/24 dynamic.*default route/);
  assert.match(out,/eth1 DOWN/);
  assert.doesNotMatch(out,/203\.0\.113/);
});
