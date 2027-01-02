'use strict';

const fs=require('node:fs');
const {isIPv4,isIPv6,BlockList}=require('node:net');
const {networkInterfaces}=require('node:os');
const {publicAddress}=require('./subscriptions');
const {public6}=require('./apps');

const port=n=>Number.isInteger(n)&&n>0&&n<=65535;

// FireRouter miniupnpd.conf.template uses one local file per internal interface.
// Keep only the endpoints and expiry. Descriptions are supplied by clients.
function leases(lan,now,dir='/run') {
  const result={lan,status:'read',items:[]};
  if (!/^[a-zA-Z0-9_.-]{1,15}$/.test(lan)) return {...result,status:'invalid'};
  let fd;
  try {
    fd=fs.openSync(dir+'/upnp.'+lan+'.leases',fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    const stat=fs.fstatSync(fd);
    if (!stat.isFile()||stat.size>262144) return {...result,status:'unavailable'};
    const buf=Buffer.alloc(stat.size);
    if (fs.readSync(fd,buf)!==stat.size) return {...result,status:'unavailable'};
    const seen=new Set();
    for (const line of buf.toString().split(/\r?\n/)) {
      if (!line) continue;
      const match=/^(TCP|UDP):(\d{1,5}):([0-9.]+):(\d{1,5}):(\d{1,11})(?::|$)/i.exec(line);
      if (!match||!port(+match[2])||!isIPv4(match[3])||!port(+match[4])) {
        result.status='partial';
        continue;
      }
      const expiresAt=+match[5]*1000||null;
      if (expiresAt && expiresAt<=now) continue;
      const item={protocol:match[1].toLowerCase(),dport:+match[2],toIP:match[3],toPort:+match[4],expiresAt};
      const key=[item.protocol,item.dport,item.toIP,item.toPort].join('/');
      if (seen.has(key)) continue;
      if (seen.size>=128) { result.status='partial'; break; }
      seen.add(key);
      result.items.push(item);
    }
  } catch(err) { result.status=err.code==='ENOENT'?'missing':'unavailable'; }
  finally { if (fd!==undefined) fs.closeSync(fd); }
  return result;
}

// As in BroDetect.recordOutPort, aggregate remote-initiated sessions by
// local endpoint. Zeek sees the translated port, not the original WAN port.
function observed(rows,interfaces,links,local=networkInterfaces()) {
  const internal=new BlockList(),groups=new Map();
  const subnets=interfaces.filter(i=>i.type==='lan').flatMap(i=>[i.subnet,...(i.ip6_subnets||[])]);
  for (const cidr of [...subnets,...links.map(l=>l.network)]) {
    if (!cidr) continue;
    const [ip,bits]=cidr.split('/');
    if (isIPv4(ip)||isIPv6(ip)) internal.addSubnet(ip,Number(bits),isIPv6(ip)?'ipv6':'ipv4');
  }
  const own=new Set(Object.values(local).flat().map(i=>i.address));
  for (const {target,body,activity} of rows) {
    const f=JSON.parse(body);
    if (f.direction!=='Inbound'||!port(f.devicePort)||!['tcp','udp'].includes(f.protocol)) continue;
    const six=isIPv6(f.ip);
    if (!(six?public6(f.ip):publicAddress(f.ip,{}))||own.has(f.ip)||internal.check(f.ip,six?'ipv6':'ipv4')) continue;
    const key=[target,f.interface,f.deviceIP,f.protocol,f.devicePort].join('/');
    if (!groups.has(key)) groups.set(key,{target,lan:f.interface,ip:f.deviceIP,protocol:f.protocol,
      port:f.devicePort,lastSeen:Math.round(activity*1000),remote:f.ip,count:0});
    groups.get(key).count++;
  }
  return {items:[...groups.values()].slice(0,100),total:groups.size};
}
module.exports={leases,observed};
