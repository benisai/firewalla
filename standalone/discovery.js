'use strict';
const fs=require('node:fs');
const file='/run/firewalla-zeek/services.json';
const clean=s=>s.replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,96);

// Decode only the multicast records used by BonjourSensor. Limit compression
// jumps and lengths before accepting any untrusted advertisement.
function bonjour(b) {
  if (b.length<12||!(b[2]&128)) return [];
  function name(pos) {
    let end=0;
    const labels=[];
    for (let n=0;n<64;n++) {
      const length=b.readUInt8(pos++);
      if (!length) return [labels.join('.'),end||pos];
      if (length>=192) {
        end ||= pos+1;
        const offset=(length&63)*256+b.readUInt8(pos);
        if (offset>=pos-1) break;
        pos=offset;
      } else {
        if (length>63||pos+length>b.length) break;
        labels.push(b.toString('utf8',pos,pos+length));
        pos+=length;
      }
    }
    throw Error('Invalid service name');
  }
  let p=12;
  for (let i=0;i<b.readUInt16BE(4);i++) p=name(p)[1]+4;
  const out=[];
  for (let i=0;i<b.readUInt16BE(6)+b.readUInt16BE(8)+b.readUInt16BE(10)&&i<64;i++) {
    const [key,k]=name(p),type=b.readUInt16BE(k),ttl=b.readUInt32BE(k+4);
    p=k+10+b.readUInt16BE(k+8);
    if (p>b.length) break;
    if (type!==33&&type!==12) continue;
    const label=type===33?key:name(k+10)[0];
    const m=/^(.+)\.(_[a-z0-9-]+\._(?:tcp|udp))\.local$/i.exec(label);
    if (m&&m[1]!=='_services._dns-sd') out.push({name:clean(m[1]),service:'Bonjour · '+m[2],ttl});
  }
  return out;
}
function ssdp(b) {
  const text=b.toString('utf8');
  if (!/^(NOTIFY |HTTP\/1\.1 200 )/i.test(text)) return [];
  const field=k=>clean(new RegExp('^'+k+':[ \\t]*(.+)$','im').exec(text)?.[1]||'');
  const service=(field('NT')||field('ST')).match(/:(?:device|service):([^:]+):/i)?.[1];
  if (!service) return [];
  // No LOCATION fetches. A device controls this URL.
  return [{name:field('FRIENDLYNAME'),service:'SSDP · '+service,ttl:field('NTS')==='ssdp:byebye'?0:
    Number(/max-age\s*=\s*(\d+)/i.exec(field('CACHE-CONTROL'))?.[1]||1800)}];
}
function packet(b) {
  if (b.length<42||b.readUInt16BE(12)!==2048||b[23]!==17||(b.readUInt16BE(20)&8191)) return [];
  const p=14+(b[14]&15)*4;
  if (p<34||p+8>b.length) return [];
  const mac=b.subarray(6,12).toString('hex').match(/../g).join(':').toUpperCase();
  const ip=b.subarray(26,30).join('.'),port=b.readUInt16BE(p+2);
  const rows=port===5353?bonjour(b.subarray(p+8)):port===1900?ssdp(b.subarray(p+8)):[];
  return rows.map(r=>({...r,mac,ip}));
}
function start(lan) {
  const child=require('node:child_process').spawn('tcpdump',['-p','-i',lan,'-Q','in','-U','-s','4096','-w','-',
    'udp and ((dst host 224.0.0.251 and dst port 5353) or (dst host 239.255.255.250 and dst port 1900))'],
    {stdio:['ignore','pipe','ignore']});
  let buf=Buffer.alloc(0),read;
  const cache=new Map();
  child.on('error',()=>console.error('Service discovery unavailable'));
  child.stdout.on('data',chunk=>{
    buf=Buffer.concat([buf,chunk]);
    if (!read) {
      if (buf.length<24) return;
      read=buf[0]===0xd4?'readUInt32LE':'readUInt32BE';
      if (buf[read](0)!==0xa1b2c3d4||buf[read](20)!==1) return child.kill();
      buf=buf.subarray(24);
    }
    while (buf.length>=16) {
      const n=buf[read](8);
      if (n>4096) return child.kill();
      if (buf.length<n+16) break;
      const frame=buf.subarray(16,n+16);
      buf=buf.subarray(n+16);
      try {
        for (const {mac,ip,name,service,ttl} of packet(frame)) {
          const key=mac+'/'+service;
          cache.delete(key);
          if (ttl) cache.set(key,{mac,ip,name,service,until:Date.now()+Math.min(ttl,3600)*1000});
          if (cache.size>512) cache.delete(cache.keys().next().value);
        }
      } catch { /* malformed advertisement */ }
    }
  });
  return {publish() {
    for (const [k,r] of cache) if (r.until<=Date.now()) cache.delete(k);
    fs.writeFileSync(file+'.new',JSON.stringify({lan,rows:[...cache.values()]}));
    fs.chmodSync(file+'.new',0o640);
    fs.renameSync(file+'.new',file);
  },close:()=>child.kill()};
}
function read(interfaces,now) {
  try {
    const {lan,rows}=JSON.parse(fs.readFileSync(file,'utf8'));
    const link=interfaces.find(i=>i.name===lan&&i.type==='lan');
    if (link) return d=>rows.filter(r=>r.until>now&&link.uuid===d.intf&&r.ip===d.ipv4&&r.mac===d.mac).slice(-8);
  } catch {}
  return ()=>[];
}
// WOLSensor.createMagicPacket, shared without loading the cloud sensor graph.
function magic(mac) {
  require('./quarantine').validate([mac]);
  return Buffer.concat([Buffer.alloc(6,255),...Array(16).fill(Buffer.from(mac.replaceAll(':',''),'hex'))]);
}
async function wake({mac,lan}) {
  const packet=magic(mac);
  const link=require('./addressing').links().find(l=>!l.wanOnly&&l.online&&l.lan===lan);
  if (!link) throw Error('LAN unavailable');
  const [addr,bits]=link.network.split('/');
  const broadcast=addr.split('.').map((n,i)=>Number(n)|(255>>Math.min(8,Math.max(0,Number(bits)-8*i)))).join('.');
  const socket=require('node:dgram').createSocket('udp4');
  await new Promise((resolve,reject)=>{
    socket.once('error',reject);
    socket.bind(0,link.gateway,()=>{
      try { socket.setBroadcast(true); socket.send(packet,9,broadcast,e=>e?reject(e):resolve()); }
      catch(e) { reject(e); }
    });
  }).finally(()=>socket.close());
  return {sent:true};
}
module.exports={read,start,bonjour,ssdp,magic,wake};
