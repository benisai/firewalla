'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {isIP} = require('node:net');
const flowEndpoints = require('../../net2/flowEndpoints');
const isMac = require('../../net2/isMacAddress');
const {failedHandshake,dnsKey,limitDnsAnswers,fillUDPBytes,validateCounters} = require('../../net2/zeekRecords');
const snapshot = '/run/firewalla-zeek/flows.json';
const limit = 4096;
const streams = ['dhcp','dns','http','ssl','conn_long','conn'];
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
  const fingerprints=require('./fingerprints').collector();
  const attempts = new Map();
  const negatives = new Map();
  const names = new Map(), connections = new Map(), answers = new Map();
  // Scope DNS hints to one client. A shared CDN address is not evidence of
  // another device's destination. Prefer explicit TLS or HTTP evidence.
  const answerKey = (ip,hw,remote) => ip+'|'+hw+'|'+dnsKey(remote);
  function cacheAnswers(r,host) {
    const client = r['id.orig_h'], hw = mac(r.orig_l2_addr);
    if (!hw || !isIP(client) || isIP(host) || !Array.isArray(r.answers) ||
        r.rejected || (r.rcode !== undefined && r.rcode !== 0) ||
        !['A','AAAA'].includes(r.qtype_name) || !Array.isArray(r.TTLs)) return;
    const allowed = new Set(limitDnsAnswers(r.answers.filter(v=>typeof v==='string')));
    for (const [i,ip] of r.answers.entries()) {
      if (!allowed.has(ip) || !isIP(ip) || ['0.0.0.0','::','198.51.100.100','198.51.100.101'].includes(ip)) continue;
      const ttl = r.TTLs[i];
      if (!Number.isFinite(ttl) || ttl<=0) continue;
      const key = answerKey(client,hw,ip);
      const prior = answers.get(key);
      const conflict = prior && prior.until>r.ts && prior.host!==host;
      remember(answers,key,{ts:r.ts,host:conflict ? null : host,
        until:Math.max(conflict ? prior.until : 0,r.ts+Math.min(ttl,3600))});
    }
  }
  function ingest(type, r) {
    if (!Number.isFinite(r?.ts) || r.ts < since || r.ts > now()/1000+60) return;
    if (type==='dhcp') return fingerprints.ingest(type,r);
    if (typeof r.uid !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(r.uid)) return;
    if (type==='http') fingerprints.ingest(type,r);
    if (type !== 'conn' && type !== 'conn_long') {
      const host = type === 'dns' ? r.query : type === 'ssl' ? r.server_name : r.host;
      if (typeof host === 'string' && /^[a-z0-9_.-]{1,253}$/i.test(host)) {
        if (type === 'dns') {
          cacheAnswers(r,host.toLowerCase());
          const client = mac(r.orig_l2_addr);
          if (client && r.rcode===3 && r['id.resp_p']===53 && isIP(r['id.orig_h'])===4 &&
              isIP(r['id.resp_h'])===4 && validCount(r.trans_id)) {
            const id = [r.uid,r.ts,r.trans_id].join(':');
            remember(negatives,id,{id,ts:r.ts,mac:client,src:r['id.orig_h'],dst:r['id.resp_h'],
              domain:host.toLowerCase().replace(/\.$/,'')});
          }
        }
        if (type === 'ssl' || names.get(r.uid)?.source !== 'ssl')
          remember(names,r.uid,{host,source:type});
      }
      return;
    }
    // BroDetect.processConnData fields. Long records are cumulative for a UID.
    const sh = r['id.orig_h'], dh = r['id.resp_h'], sp = r['id.orig_p'], dp = r['id.resp_p'];
    if (['127.0.0.1','::1'].includes(sh) || ['127.0.0.1','::1'].includes(dh) ||
        (r.orig_ip_bytes===0 && r.resp_ip_bytes===0)) return;
    if (r.proto==='udp' && isIP(sh)===6) {
      // IPv6 uses a 40 byte base header, not IPv4's 20 bytes.
      for (const side of ['orig','resp']) if (r[side+'_ip_bytes'])
        r[side+'_bytes'] ??= r[side+'_ip_bytes']-48;
    } else fillUDPBytes(r);
    const ob = r.orig_bytes ?? 0, rb = r.resp_bytes ?? 0, du = r.duration ?? 0;
    if (!isIP(sh) || !isIP(dh) || sh === dh || !['tcp','udp','icmp','icmp6'].includes(r.proto) ||
        ![sp,dp].every(p=>validCount(p) && p<=65535) || !validCount(ob) || !validCount(rb) ||
        !Number.isFinite(du) || du < 0 || r.ts+du > now()/1000+60) return;
    // Keep failed handshakes separate from traffic accounting and quota usage.
    const source=mac(r.orig_l2_addr);
    if (type==='conn' && source && r.proto==='tcp' && dp && !ob && !rb &&
        isIP(sh)===4 && isIP(dh)===4 && ['REJ','S0','RSTOS0'].includes(r.conn_state) &&
        failedHandshake({...r,orig_bytes:ob,resp_bytes:rb}))
      remember(attempts,r.uid,{ts:r.ts,mac:source,sh,dh,dp});
    // No appliance speed ceiling: a gigabit Ubuntu NIC can exceed the board default.
    if ((!ob && !rb) || !validateCounters({...r,orig_bytes:ob,resp_bytes:rb},{missedBytesRatio:0.98})) return;
    const ongoing = type === 'conn_long';
    const previous = connections.get(r.uid);
    if (previous && (previous.du>du || (ongoing && !previous.ongoing) ||
        previous.ob>ob || previous.rb>rb)) return;
    remember(connections,r.uid,{ts:r.ts,du,sh,dh,sp:[sp],dp,ob,rb,pr:r.proto,ongoing,
      host:previous?.host,source:previous?.source,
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
        } else {
          const direct = names.get(uid);
          const hint = c.smac && answers.get(answerKey(c.sh,c.smac,c.dh));
          if (direct) Object.assign(c,direct);
          if (!direct && !c.host && hint?.host && hint.ts<=c.ts && c.ts<hint.until) {
            c.host = hint.host;
            c.source = 'dns-answer';
          }
          rows.push({...c,uid});
        }
      }
      rows.sort((a,b)=>(b.ts+b.du)-(a.ts+a.du));
      for (const [key,event] of negatives) if (event.ts<checkedAt/1000-60) negatives.delete(key);
      for (const [uid,r] of attempts) if (r.ts<checkedAt/1000-120) attempts.delete(uid);
      return {interface:iface,checkedAt,rows,attempts:[...attempts.values()],fingerprints:fingerprints.samples(connections,checkedAt/1000),negatives:[...negatives.values()]};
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
    if (device) return (device.ipv4 === ip || device.ipv6Addr?.includes(ip)) && !!hw && mac(device.mac) === hw;
    // On routed and virtual links the Ethernet header can identify a different hop.
    return intf.addresses?.has(ip) || ip === intf.ip_address || intf.ip4_addresses?.includes(ip) ||
      intf.ip6_addresses?.includes(ip) || intf.subnet?.split('/')[0] === ip;
  }
  const from = matches(c.sh,c.smac);
  if (!from && !matches(c.dh,c.dmac)) return null;
  const endpoint = flowEndpoints({...c,lh:from ? c.sh : c.dh});
  return {...endpoint,ts:c.ts,duration:c.du,ongoing:c.ongoing,host:c.host,source:c.source,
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
