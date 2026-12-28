'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {isIP} = require('node:net');
const flowEndpoints = require('../../net2/flowEndpoints');
const isMac = require('../../net2/isMacAddress');
const snapshot = '/run/firewalla-zeek/flows.json';
const limit = 4096;
const streams = ['dns','http','ssl','conn_long','conn'];
const validCount = n => Number.isSafeInteger(n) && n >= 0;
const mac = s => typeof s === 'string' && isMac(s) ? s.toUpperCase() : null;

function remember(map, key, value) {
  map.delete(key);
  map.set(key,value);
  if (map.size > limit) map.delete(map.keys().next().value);
}

// Keep an open descriptor across rotation so the last complete lines aren't lost.
function tail(file, accept) {
  let fd, inode, offset = 0;
  function drain() {
    const size = fs.fstatSync(fd).size;
    if (size < offset) offset = 0;
    const start = Math.max(offset,size - 2*1024*1024);
    if (size === start) return;
    const buf = Buffer.allocUnsafe(size-start);
    const n = fs.readSync(fd,buf,0,buf.length,start);
    if (!n) return;
    const end = buf.lastIndexOf(10,n-1);
    if (end < 0) return;
    const lines = buf.toString('utf8',0,end).split('\n');
    if (start > offset) lines.shift();
    offset = start + end + 1;
    for (const line of lines) {
      if (!line || line.length > 65536) continue;
      let record;
      try { record = JSON.parse(line); } catch { continue; }
      accept(record);
    }
  }
  function close() {
    if (fd !== undefined) fs.closeSync(fd);
    fd = undefined;
    offset = 0;
  }
  return {
    close,
    poll() {
      if (fd !== undefined) drain();
      const current = fs.statSync(file,{throwIfNoEntry:false});
      if (!current || (fd !== undefined && current.ino === inode)) return;
      close();
      try { fd = fs.openSync(file,'r'); }
      catch (e) { if (e.code === 'ENOENT') return; throw e; }
      inode = fs.fstatSync(fd).ino;
      drain();
    }
  };
}

function reader(dir, iface, since = Date.now()/1000, now = Date.now) {
  const names = new Map(), connections = new Map();
  function ingest(type, r) {
    if (typeof r?.uid !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(r.uid) ||
        !Number.isFinite(r.ts) || r.ts < since || r.ts > now()/1000+60) return;
    if (type !== 'conn' && type !== 'conn_long') {
      const host = type === 'dns' ? r.query : type === 'ssl' ? r.server_name : r.host;
      if (typeof host === 'string' && /^[a-z0-9_.-]{1,253}$/i.test(host))
        remember(names,r.uid,host);
      return;
    }
    // BroDetect.processConnData fields. Long records are cumulative for a UID.
    const sh = r['id.orig_h'], dh = r['id.resp_h'], sp = r['id.orig_p'], dp = r['id.resp_p'];
    const ob = r.orig_bytes ?? 0, rb = r.resp_bytes ?? 0, du = r.duration ?? 0;
    if (!isIP(sh) || !isIP(dh) || sh === dh || !['tcp','udp','icmp','icmp6'].includes(r.proto) ||
        ![sp,dp].every(p=>validCount(p) && p<=65535) || !validCount(ob) || !validCount(rb) ||
        !Number.isFinite(du) || du < 0 || r.ts+du > now()/1000+60) return;
    const ongoing = type === 'conn_long';
    if (ongoing && connections.get(r.uid)?.ongoing === false) return;
    remember(connections,r.uid,{ts:r.ts,du,sh,dh,sp:[sp],dp,ob,rb,pr:r.proto,ongoing,
      smac:mac(r.orig_l2_addr),dmac:mac(r.resp_l2_addr),
      service:typeof r.service === 'string' ? r.service.slice(0,40) : ''});
  }
  const tails = streams.map(type=>tail(path.join(dir,type+'.log'),r=>ingest(type,r)));
  return {
    close:()=>tails.forEach(t=>t.close()),
    poll() {
      for (const t of tails) t.poll();
      const checkedAt = now(), rows = [];
      for (const [uid,c] of connections) {
        if (c.ts+c.du < checkedAt/1000-86400) {
          connections.delete(uid);
          names.delete(uid);
        } else rows.push({...c,uid,host:names.get(uid)});
      }
      rows.sort((a,b)=>(b.ts+b.du)-(a.ts+a.du));
      return {interface:iface,checkedAt,rows};
    }
  };
}

function publish(batch, file = snapshot) {
  fs.writeFileSync(file+'.new',JSON.stringify(batch),{mode:0o600});
  fs.chmodSync(file+'.new',0o640);
  fs.renameSync(file+'.new',file);
}

async function load(file = snapshot) {
  return JSON.parse(await fs.promises.readFile(file,'utf8'));
}

function project(c, intf, device) {
  function matches(ip, hw) {
    if (device) return device.ipv4 === ip && !!hw && mac(device.mac) === hw;
    // On routed and virtual links the Ethernet header can identify a different hop.
    return intf.addresses?.has(ip) || ip === intf.ip_address || intf.ip4_addresses?.includes(ip) ||
      intf.ip6_addresses?.includes(ip) || intf.subnet?.split('/')[0] === ip;
  }
  const from = matches(c.sh,c.smac);
  if (!from && !matches(c.dh,c.dmac)) return null;
  const endpoint = flowEndpoints({...c,lh:from ? c.sh : c.dh});
  return {...endpoint,ts:c.ts,duration:c.du,ongoing:c.ongoing,host:c.host,
    service:c.service,direction:from ? 'Outbound' : 'Inbound'};
}

function forDevice(batch, intf, device) {
  const flows = [];
  for (const c of batch.rows) {
    const flow = project(c,intf,device);
    if (flow) flows.push(flow);
    if (flows.length === 100) break;
  }
  return flows;
}

module.exports = {reader,publish,load,forDevice,project};
