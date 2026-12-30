'use strict';

const fs=require('node:fs');
const path=require('node:path');
const https=require('node:https');
const {Resolver}=require('node:dns').promises;
const {BlockList,isIPv4}=require('node:net');
const {networkInterfaces}=require('node:os');
const {randomUUID}=require('node:crypto');
const {publish,selectLists,enabledLists}=require('../sensor/adblockCore');

const maxBytes=8*1024*1024;
const excluded=new BlockList();
for (const cidr of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16',
  '172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16',
  '198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']) {
  const [ip,bits]=cidr.split('/');
  excluded.addSubnet(ip,Number(bits));
}
function publicAddress(ip,interfaces=networkInterfaces()) {
  return isIPv4(ip) && !excluded.check(ip) &&
    !Object.values(interfaces).flat().some(entry=>entry.address===ip);
}

function source(value) {
  if (typeof value!=='string' || value.length>512 || !/^https:\/\//i.test(value) ||
      /[\x00-\x20\x7f\\?#]/.test(value)) throw Error('Invalid URL');
  const url=new URL(value);
  if (url.href.length>512 || url.protocol!=='https:' || url.username || url.password || url.port ||
      isIPv4(url.hostname) || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname))
    throw Error('Expected a public HTTPS feed');
  return url.href;
}

// Pin the validated A record for this request, preserving TLS hostname checks.
// No redirects, cookies, proxy, compressed bodies or access to local services.
async function download(value) {
  const url=new URL(source(value));
  const signal=AbortSignal.timeout(10000);
  const resolver=new Resolver({timeout:1500,tries:2});
  signal.addEventListener('abort',()=>resolver.cancel(),{once:true});
  const addresses=await resolver.resolve4(url.hostname);
  if (!addresses.length || !addresses.every(ip=>publicAddress(ip))) throw Error('Nonpublic feed address');
  return new Promise((resolve,reject)=>{
    const req=https.get(url,{family:4,agent:false,signal,
      lookup:(_host,_options,done)=>done(null,addresses[0],4)},res=>{
      const chunks=[];
      let size=0;
      res.on('error',reject);
      if (res.statusCode!==200 || res.headers['content-encoding'] ||
          Number(res.headers['content-length'])>maxBytes) return res.destroy(Error('Invalid feed response'));
      res.on('data',chunk=>{
        size+=chunk.length;
        if (size>maxBytes) return res.destroy(Error('Feed too large'));
        chunks.push(chunk);
      });
      res.on('end',()=>res.complete ? resolve(Buffer.concat(chunks).toString('utf8')) : reject(Error('Partial download')));
    });
    req.on('error',reject);
  });
}

function normalize(text,domains) {
  if (typeof text!=='string' || Buffer.byteLength(text)>maxBytes) throw Error('Oversized list');
  const lines=[];
  for (const match of text.matchAll(/[^\n]+/g)) {
    const line=match[0].split('#',1)[0].trim();
    if (!line || line.startsWith('!')) continue;
    const name=line.replace(/^(?:0\.0\.0\.0|127\.0\.0\.1|::1?)\s+/,'').replace(/^\*\./,'');
    if (/^(?:localhost|localhost\.localdomain|ip6-localhost|ip6-loopback|0\.0\.0\.0)$/i.test(name)) continue;
    if (!name || lines.length>=250000) throw Error('Invalid list size');
    lines.push(name);
  }
  const entries=domains(lines.join('\n'),'subscription');
  const count=text.match(/^# Number of entries: (\d+)\s*$/m);
  if (!entries.size || (count && entries.size!==Number(count[1]))) throw Error('Empty or incomplete feed');
  return {text:[...entries].join('\n'),count:entries.size};
}

function command(m) {
  if (m.action==='subscribe') {
    if (typeof m.name!=='string' || !m.name.trim() || m.name.length>48 || /[\x00-\x1f]/.test(m.name))
      throw Error('Invalid name');
    return ['subscribe',m.name.trim(),source(m.url)];
  }
  if (!['pause','resume','refresh','unsubscribe'].includes(m.action) ||
      typeof m.id!=='string' || !/^[a-f0-9-]{36}$/.test(m.id)) throw Error('Invalid subscription');
  return [m.action,m.id];
}
function read(dir) {
  const file=path.join(dir,'subscriptions.json');
  if (!fs.existsSync(file)) return [];
  if (fs.statSync(file).size>2*maxBytes) throw Error('Oversized subscription cache');
  return JSON.parse(fs.readFileSync(file,'utf8'));
}
function summary(items) {
  return items.map(({id,name,url,enabled,count,updated,failed})=>({id,name,url,enabled,count,updated,failed}));
}
function active(items) {
  const catalog=Object.fromEntries(items.map(s=>[s.id,{default:s.enabled}]));
  const selected=new Set(enabledLists(selectLists(catalog)));
  return items.filter(s=>selected.has(s.id));
}
function withinLimits(items) {
  if (items.reduce((n,s)=>n+s.count,0)>250000 || Buffer.byteLength(JSON.stringify(items))>2*maxBytes)
    throw Error('Combined subscription limit exceeded');
}
async function save(dir,items) {
  withinLimits(items);
  await publish(path.join(dir,'subscriptions.json'),tmp=>fs.promises.writeFile(tmp,JSON.stringify(items),{mode:0o600}));
}
async function update(items,args,domains,fetch=download) {
  const [action,id,url]=args;
  let targets=[];
  if (action==='subscribe') {
    const [,name,href]=command({action,name:id,url});
    if (items.length>=8 || items.some(s=>s.url===href)) throw Error('Duplicate or too many subscriptions');
    const item={id:randomUUID(),name,url:href,enabled:true,count:0};
    items.push(item);
    targets=[item];
  } else if (action==='update') targets=active(items);
  else {
    command({action,id});
    const item=items.find(s=>s.id===id);
    if (!item) throw Error('Unknown subscription');
    if (action==='unsubscribe') items.splice(items.indexOf(item),1);
    if (action==='pause') item.enabled=false;
    if (action==='resume') item.enabled=true;
    if (action==='refresh' || action==='resume') targets=[item];
  }
  // Three batches at most, leaving time for Normal and both DNS health checks.
  async function worker() {
    while (targets.length) {
      const item=targets.shift();
      const old={...item};
      try {
        const parsed=normalize(await fetch(item.url),domains);
        Object.assign(item,parsed,{updated:Date.now(),failed:null});
        withinLimits(items);
      } catch {
        if (!old.count) throw Error('Cannot load subscription');
        Object.assign(item,old,{failed:Date.now()});
      }
    }
  }
  await Promise.all([worker(),worker(),worker()]);
}
module.exports={source,publicAddress,download,normalize,command,read,save,summary,active,update};
