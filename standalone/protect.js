'use strict';

const {isIPv4}=require('node:net');
const {publicAddress}=require('./public-address');
const {isLocalDomainSuffixValid,isReservedLocalHostname}=require('../util/domainRules');
const {matchDomain}=require('../alarm/CategoryDomain');
const core=require('../alarm/ActiveProtectCore');
const {Rule}=require('../net2/Iptables');
const {refresh}=require('./custom-rules');

const empty={revision:0,mode:'monitor',targets:[]};
function check(p) {
  if (!p || Object.keys(p).length!==3 || !Number.isSafeInteger(p.revision) || p.revision<0 ||
      !['monitor','block','off'].includes(p.mode) || !Array.isArray(p.targets) ||
      p.targets.length>512 || JSON.stringify(p).length>10000 ||
      new Set(p.targets).size!==p.targets.length) throw Error('Invalid threat list');
  let names=0;
  for (const t of p.targets) {
    if (typeof t!=='string') throw Error('Expected an indicator');
    if (publicAddress(t,{})) continue;
    if (++names>32 || !/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(t) ||
        /(^|\.)-|-(\.|$)|\.(local|lan|arpa|localhost)$/.test(t) ||
        !isLocalDomainSuffixValid(t) || isReservedLocalHostname(t)) throw Error('Invalid public IP or domain');
  }
  return p;
}
function change(previous,input) {
  if (check(input).revision!==previous.revision) throw Error('Refresh Active Protect');
  return check({...input,revision:input.revision+1});
}
function resolve(p,cache,query,now) {
  if (p.mode!=='block') return {};
  const items=p.targets.filter(t=>!isIPv4(t)).map(target=>({target,type:'domain'}));
  const safeQuery=query && (names=>{
    const answers=query(names);
    return Object.fromEntries(names.map(name=>[name,(answers[name]||[]).filter(ip=>publicAddress(ip,{}))]));
  });
  const result=refresh({items},cache,safeQuery,now,undefined,undefined,false);
  for (const entry of Object.values(result)) {
    entry.ips=entry.ips.filter(ip=>publicAddress(ip,{}));
    if (!entry.ips.length) entry.stale=true;
  }
  return result;
}
function destinations(p,cache) {
  if (!core.isActiveProtectRule({...core.policy(),action:p.mode})) return [];
  const ips=new Set(p.targets.flatMap(t=>isIPv4(t)?[t]:cache[t]?.ips||[]));
  return [...ips].filter(ip=>publicAddress(ip,{}));
}
function lines(p,cache) {
  return destinations(p,cache).map(ip=>
    '-A '+new Rule().chn('FIREWALLA_POLICY').dst(ip).jmp('DROP').essential());
}

// Only consume passive observations. Never add observed addresses to a firewall set.
function detect(p,batch,devices,now,seen,notify) {
  if (p.mode==='off' || !Number.isFinite(batch?.checkedAt) || Math.abs(batch.checkedAt-now)>45000) return {};
  const clients=new Map(devices.map(d=>[d.mac,d.ipv4Addr||d.ipv4]));
  const valid=(mac,ip,ts)=>isIPv4(ip) && clients.get(mac)===ip && ts*1000<=now && ts*1000>=now-60000;
  const names=new Set(p.targets.filter(t=>!isIPv4(t)).map(t=>'*.'+t));
  const ips=new Set(p.targets.filter(isIPv4));
  const recent=new Map(Object.entries(seen||{}).filter(([,at])=>at>now-900000));
  let budget=20;
  function alarm(mac,key,title,fields) {
    const id=mac+'/'+key;
    if (recent.has(id) || !budget) return;
    budget--;
    recent.set(id,now);
    notify(mac,'ALARM_INTEL',title,{'p.security.category':core.policy().category,...fields});
  }
  const failures=new Map();
  for (const r of [...(batch.negatives||[]),...batch.rows]) {
    const mac=r.smac||r.mac;
    if (!valid(mac,r.sh||r.src,r.ts)) continue;
    const host=String(r.domain||r.host||'').toLowerCase().replace(/\.$/,'');
    const name=host.length<=253 && /^[a-z0-9_.-]+$/.test(host) && matchDomain(names,host);
    if (name || ips.has(r.dh)) {
      const fields={'p.dest.name':name?host:undefined,'p.dest.ip':r.dh,'p.dest.port':name && !r.domain?r.dp:undefined,
        'p.severity':'major'};
      const dest=core.readableDestination(fields);
      alarm(mac,name?host:r.dh,'Threat list match · '+dest,{...fields,'p.dest.readableName':dest});
    }
    if (r.domain && !/\.(local|lan|arpa)$/.test(host) && host.includes('.')) {
      if (!failures.has(mac)) failures.set(mac,new Set());
      failures.get(mac).add(host);
    }
  }
  for (const [mac,set] of failures) if (set.size>=30)
    alarm(mac,'NXDOMAIN','Unusual DNS failures · '+set.size+' distinct names in one minute',
      {'p.severity':'minor','p.dns.failed':set.size});
  return Object.fromEntries([...recent].slice(-1000));
}
// The downloaded list never enters the editable local policy or portable backup.
function feed(folder,now) {
  const fs=require('node:fs');
  const dir=folder+'adblock/protect';
  if (fs.existsSync(dir+'/subscriptions.json')) {
    const feeds=require('./subscriptions');
    const items=feeds.active(feeds.read(dir));
    return items.length ? feeds.threatAddresses(items,now) : null;
  }
  if (!fs.existsSync(folder+'adblock/ipsum.enabled')) return null;
  try {
    const {at,ips}=JSON.parse(fs.readFileSync(folder+'adblock/ipsum.json','utf8'));
    if (Number.isSafeInteger(at) && at<=now && now-at<72*3600000 &&
        Array.isArray(ips) && ips.length<=512 && ips.every(ip=>publicAddress(ip,{}))) return ips;
  } catch {}
  return [];
}
function effective(policy,ips) {
  return ips?.length ? {...policy,targets:policy.targets.concat(ips)} : policy;
}
module.exports={feed,effective,destinations,empty,check,change,resolve,lines,detect};
