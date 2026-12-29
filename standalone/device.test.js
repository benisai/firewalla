'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const {compile,combined,update} = require(process.cwd()+'/standalone/policies');
const mac = '02:00:00:00:00:AB';
const manual = [{type:'ip',target:'192.0.2.1',action:'allow',seq:1}];

function fixture(t) {
  const root = fs.mkdtempSync(os.tmpdir()+'/device.')+'/';
  t.after(()=>fs.rmSync(root,{recursive:true}));
  fs.mkdirSync(root+'run');
  fs.writeFileSync(root+'policies.json',JSON.stringify(manual));
  const opts = {config:root,runtime:root+'run/',install:p=>{opts.plan=p;}};
  update('init',null,opts);
  return opts;
}

test('pause precedes manual allow and survives reload, restart and repeated clicks',t=>{
  const opts = fixture(t);
  const pause = {mac:mac.toLowerCase(),blocked:true};
  for (const action of ['device','device','reload','init']) {
    const state = update(action,pause,opts);
    assert.deepEqual(state.blocked,[mac]);
    assert.equal(state.rules,2);
    assert.match(opts.plan.input,/--mac-source 02:00:00:00:00:AB -j DROP\n-A FIREWALLA_POLICY .* -j RETURN/);
  }
  update('device',{mac,blocked:false},opts);
  assert.equal(opts.plan.input,compile(manual).input);
  assert.equal(fs.readFileSync(opts.config+'policies.json','utf8'),JSON.stringify(manual));
});

test('reject malformed device requests and unapplied manual edits',t=>{
  const opts = fixture(t);
  for (const req of [{mac,blocked:1},{mac,blocked:true,file:'x'},{mac:'FF:FF:FF:FF:FF:FF',blocked:true}])
    assert.throws(()=>update('device',req,opts));
  fs.writeFileSync(opts.config+'policies.json','[]');
  assert.throws(()=>update('device',{mac,blocked:true},opts),/Reload/);
  assert.throws(()=>combined([],Array(513).fill(mac)));
});

test('failed kernel apply keeps saved block and status intact',t=>{
  const opts = fixture(t);
  update('device',{mac,blocked:true},opts);
  opts.install = ()=>{throw Error('restore failed');};
  assert.throws(()=>update('device',{mac,blocked:false},opts),/restore failed/);
  assert.deepEqual(JSON.parse(fs.readFileSync(opts.config+'device-blocks.json')),[mac]);
  assert.deepEqual(JSON.parse(fs.readFileSync(opts.runtime+'policies.json')).blocked,[mac]);
});

test('socket client sends exactly one request and waits for the response',async t=>{
  const path = fs.mkdtempSync('/tmp/fw-device-');
  const server = require('node:net').createServer({allowHalfOpen:true},socket=>{
    let text = '';
    socket.on('data',chunk=>{text+=chunk;});
    socket.on('end',()=>socket.end(text));
  });
  t.after(()=>{server.close();fs.rmSync(path,{recursive:true});});
  server.listen(path+'/sock');
  await require('node:events').once(server,'listening');
  const {sendDevice} = require(process.cwd()+'/standalone/policies');
  for (const message of ['status',{mac,blocked:true}])
    assert.deepEqual(await sendDevice(message,path+'/sock'),message);
});
