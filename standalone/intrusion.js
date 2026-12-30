'use strict';

const {isIPv4}=require('node:net');
const {publicAddress}=require('./public-address');
const {scanMessage}=require('../net2/zeekRecords');
const {Rule}=require('../net2/Iptables');
const isMac=require('../net2/isMacAddress');

const empty={revision:0,mode:'monitor'};
const services=[22,23,445,3389,5900];
const duration=600000;
const key=r=>r.mac+'/'+(r.host||r.port);
function check(v) {
  if (!v || Object.keys(v).length!==2 || !Number.isSafeInteger(v.revision) || v.revision<0 ||
      !['monitor','prevent','off'].includes(v.mode)) throw Error('Invalid intrusion policy');
  return v;
}
function eligible(mac) {
  return typeof mac==='string' && isMac(mac) && mac!=='00:00:00:00:00:00' && !(parseInt(mac,16)&1);
}

// Require both link-layer identity and current address on the observed LAN.
function detect(snapshot,now) {
  const batch=snapshot?.threatBatch;
  const lan=snapshot?.interfaces?.find(i=>i.type==='lan' && i.name===batch?.interface);
  const fresh=t=>Number.isFinite(t) && Math.abs(now-t)<=45000;
  if (!lan || !fresh(batch?.checkedAt) || !fresh(snapshot.observedAt) ||
      snapshot.zeek?.state!=='running' || snapshot.zeek.interface!==lan.name || snapshot.zeek.flowError ||
      !Array.isArray(batch.attempts)) return [];
  const clients=new Map(snapshot.devices.filter(d=>d.intf===lan.uuid).map(d=>[d.mac,d.ipv4Addr||d.ipv4]));
  const groups=new Map();
  function track(target,value,ts) {
    const id=key(target);
    if (!groups.has(id)) groups.set(id,{...target,values:new Set(),last:0});
    const g=groups.get(id);
    g.last=Math.max(g.last,ts);
    g.values.add(value);
  }
  for (const {mac,sh,dh,dp,ts} of batch.attempts.slice(-4096)) {
    if (!eligible(mac) || !isIPv4(sh) || clients.get(mac)!==sh || !publicAddress(dh,{}) ||
        !Number.isInteger(dp) || dp<1 || dp>65535 || !Number.isFinite(ts) ||
        ts*1000>now || ts*1000<now-120000) continue;
    track({mac,host:dh,src:sh},dp,ts);
    if (services.includes(dp)) track({mac,port:dp,src:sh},dh,ts);
  }
  return [...groups.values()].filter(g=>g.values.size>= (g.host?15:25)).slice(0,64)
    .map(({values,...g})=>({...g,count:values.size}));
}

function validate(r) {
  if (!eligible(r.mac) || !(r.host && !r.port && publicAddress(r.host,{}) ||
      !r.host && services.includes(r.port))) throw Error('Invalid containment scope');
}
function active(rows,now) {
  return rows.filter(r=>r.until>now);
}
function add(rows,targets,now) {
  if (!Array.isArray(targets) || !targets.length || targets.length>64) throw Error('Invalid incident list');
  const result=active(rows,now);
  for (const {mac,host,port} of targets) {
    const r={mac,host,port};
    validate(r);
    if (result.length<64 && !result.some(item=>key(item)===key(r))) result.push({...r,until:now+duration});
  }
  return result;
}
function lines(rows) {
  return rows.map(r=>{
    validate(r);
    const stop=new Date(r.until).toISOString().slice(0,19);
    const rule=new Rule().chn('FIREWALLA_POLICY').pro('tcp').mdl('mac','--mac-source '+r.mac)
      .mdl('conntrack','--ctstate NEW').mdl('time','--datestop '+stop);
    if (r.host) rule.dst(r.host);
    else rule.dport(String(r.port));
    return '-A '+rule.jmp('DROP').essential();
  });
}

function observe(state,snapshot,now,notify) {
  const seen=new Map(Object.entries(state.scans||{}).filter(([,at])=>at>now-duration));
  for (const r of snapshot.scans||[]) {
    if (seen.has(key(r))) continue;
    const until=snapshot.containment?.find(item=>key(item)===key(r))?.until;
    const msg=r.host?scanMessage(r.src,r.host):'Possible TCP sweep on port '+r.port;
    notify(r.mac,'ALARM_BRO_NOTICE',msg+' · '+r.count+' failed '+(r.host?'ports':'hosts')+
      (until>now?' · Temporary rule installed':snapshot.ipsError?' · Prevention unavailable':''),
      {'p.noticeType':r.host?'Scan::Port_Scan':'Scan::Address_Scan','p.local_is_client':'1',
        'p.message':msg,'p.dest.ip':r.host,'p.dest.port':r.port,'p.ips.until':until});
    seen.set(key(r),now);
  }
  state.scans=Object.fromEntries([...seen].slice(-512));
}
module.exports={check,empty,detect,active,add,lines,key,observe};
