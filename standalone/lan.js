'use strict';

const {BlockList,isIPv4} = require('node:net');
const {networkInterfaces} = require('node:os');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const {ping} = require('./monitor');
const key = 'firewalla:standalone:lan-test';
const privateRanges = new BlockList();
privateRanges.addSubnet('10.0.0.0',8);
privateRanges.addSubnet('172.16.0.0',12);
privateRanges.addSubnet('192.168.0.0',16);
const local = ip=>isIPv4(ip) && privateRanges.check(ip);

function binding(snapshot,interfaces=networkInterfaces(),now=Date.now()) {
  if (!Number.isFinite(snapshot?.observedAt) || Math.abs(now-snapshot.observedAt)>45000) return null;
  const all = snapshot.interfaces;
  const nic = all.find(i=>i.type==='lan') || (all.length===1 && all[0].type==='unassigned' && all[0]);
  if (!nic || !local(nic.ip_address)) return null;
  const addr = interfaces[nic.name]?.find(i=>!i.internal && i.address===nic.ip_address);
  if (!addr?.cidr) return null;
  return {name:nic.name,ip:nic.ip_address,cidr:addr.cidr};
}

function validPeer(nic,peer) {
  if (!nic || !local(peer) || nic.ip===peer) return false;
  const bits = Number(nic.cidr.split('/')[1]);
  if (!Number.isInteger(bits) || bits<1 || bits>31) return false;
  const number = ip=>ip.split('.').reduce((n,v)=>n*256+Number(v),0);
  const size = 2**(32-bits);
  const host = number(peer)%size;
  return Math.floor(number(peer)/size)===Math.floor(number(nic.ip)/size) &&
    (bits===31 || (host!==0 && host!==size-1));
}

async function measure(nic,peer,run=exec,probe=ping) {
  if (!validPeer(nic,peer)) throw Error('Invalid LAN peer');
  const times = await probe(peer,nic.ip).catch(()=>null);
  async function rate(reverse) {
    const args = ['-4','-c',peer,'-B',nic.ip,'-p','5201','--connect-timeout','3000','-t','5','-J'];
    if (reverse) args.push('-R');
    const {stdout} = await run('/usr/bin/iperf3',args,{timeout:14000,killSignal:'SIGKILL'});
    const bps = JSON.parse(stdout).end?.sum_received?.bits_per_second;
    if (!Number.isFinite(bps) || bps<=0) throw Error('Missing iperf3 result');
    return +(bps/1e6).toFixed(2);
  }
  const download = await rate(true);
  const upload = await rate(false);
  return {download,upload,latency:times?.latency??null,loss:times?.loss??null};
}

function lan(call,run=measure,resolve=binding) {
  const address = async ()=>resolve(JSON.parse(await call('get','firewalla:standalone:network')));
  async function read() {
    const [nic,job,last,error] = await Promise.all([address(),call('get',key),call('get',key+':last'),call('get',key+':error')]);
    const saved = JSON.parse(last);
    return {nic,pending:!!job,last:saved?.peer ? saved : null,error};
  }
  async function queue(peer) {
    const nic = await address();
    if (!validPeer(nic,peer)) return 400;
    if (!await call('get','firewalla:standalone:speed:alive')) return 503;
    if (await call('get','firewalla:standalone:speed:job')) return 409;
    if (!await call('set',key,JSON.stringify({...nic,peer}),'EX',60,'NX')) return 409;
    await call('del',key+':error');
    return 202;
  }
  async function tick() {
    const job = JSON.parse(await call('get',key));
    if (!job || job.running) return;
    const nic = await address();
    if (!validPeer(nic,job.peer) || job.ip!==nic.ip || job.name!==nic.name) return call('del',key);
    if (!await call('set',key,'{"running":true}','EX',60,'XX')) return;
    try {
      const result = await run(nic,job.peer);
      await call('setex',key+':last',86400,JSON.stringify({...result,at:Date.now(),peer:job.peer,name:nic.name}));
    } catch (err) {
      console.error('LAN test:',err.message);
      await call('setex',key+':error',120,'LAN test failed. Check that iperf3 -s is running on the peer and TCP 5201 is reachable.');
    } finally { await call('del',key); }
  }
  return {read,queue,tick};
}
module.exports = {lan,measure,binding,validPeer};
