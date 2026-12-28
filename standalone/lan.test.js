'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {binding,validPeer,measure,lan} = require(process.cwd()+'/standalone/lan');
const nic = {name:'eth0',ip:'10.0.1.2',cidr:'10.0.1.2/24'};
const peer = '10.0.1.8';

test('standalone LAN client only accepts another private host on its connected subnet',()=>{
  const select = (type,others=[],at=1000)=>binding({observedAt:at,
    interfaces:[{name:nic.name,type,ip_address:nic.ip},...others]},
    {eth0:[{address:nic.ip,cidr:nic.cidr}]},1000);
  assert.deepEqual(select('lan'),nic);
  assert.deepEqual(select('unassigned'),nic);
  assert.equal(select('wan'),null);
  assert.equal(select('unassigned',[{type:'wan'}]),null);
  assert.equal(select('lan',[],-60000),null);
  for (const bad of [nic.ip,'10.0.1.0','10.0.1.255','10.0.2.1','8.8.8.8','localhost','-s',null,undefined])
    assert.equal(validPeer(nic,bad),false);
  assert.ok(validPeer(nic,peer));
});

test('Ubuntu runs iperf3 in reverse and forward mode and initiates ping',async()=>{
  const directions = [];
  const run = async (file,args)=>{
    assert.equal(file,'/usr/bin/iperf3');
    assert.equal(args[args.indexOf('-c')+1],peer);
    assert.equal(args[args.indexOf('-B')+1],nic.ip);
    directions.push(args.includes('-R'));
    return {stdout:JSON.stringify({end:{sum_received:{bits_per_second:directions.length*100000000}}})};
  };
  const ping = async (target,addr)=>{
    assert.equal(target,peer);
    assert.equal(addr,nic.ip);
    return {latency:3,loss:10};
  };
  assert.deepEqual(await measure(nic,peer,run,ping),{download:100,upload:200,latency:3,loss:10});
  assert.deepEqual(directions,[true,false]);
  await assert.rejects(measure(nic,peer,async()=>({stdout:'{}'}),ping),/Missing/);
});

test('worker records measurements once and rechecks LAN role before starting',async()=>{
  let current=nic, calls=0;
  const keys = new Map([['firewalla:standalone:speed:alive','1']]);
  const call = async (cmd,key,...args)=>{
    if (cmd==='get') return keys.get(key)??null;
    if (cmd==='del') return keys.delete(key);
    if (cmd==='set' && args.includes('NX') && keys.has(key)) return null;
    keys.set(key,cmd==='setex' ? args[1] : args[0]); return 'OK';
  };
  const task = lan(call,async()=>{calls++;return {upload:42};},()=>current);
  assert.equal(await task.queue('8.8.8.8'),400);
  assert.equal(await task.queue(peer),202);
  assert.equal(await task.queue(peer),409);
  await task.tick();
  assert.equal((await task.read()).last.upload,42);
  await task.queue(peer);
  current=null;
  await task.tick();
  assert.equal(calls,1);
  assert.equal((await task.read()).pending,false);
});
