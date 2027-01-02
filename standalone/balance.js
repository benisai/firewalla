'use strict';
const fs=require('node:fs'),{isIPv4}=require('node:net');
const file='/run/firewalla-extra-balance/paths';
const read=f=>fs.existsSync(f)?JSON.parse(fs.readFileSync(f)):null;
const form=()=>({title:'Weighted WAN routing',note:'Set up Failover first. Balance main LAN IPv4 by address pair while both WANs pass their checks. Router DNS stays on the failover path. Device routing takes priority.',
  fields:[['primary','Primary weight','number','1'],['backup','Backup weight','number','1']]});
function validate({primary,backup},ctx) {
  if (!ctx.backup||![primary,backup].every(v=>/^\d{1,3}$/.test(v)&&+v>0&&+v<=255))
    throw Error('Configure failover and choose weights from 1 to 255');
  return {primary:+primary,backup:+backup,wan:ctx.wan,otherWan:ctx.backup,lan:ctx.links[0].lan};
}
// FireRouter addMultiPathRoute, isolated from the host and management routes.
function rows(s,h,now=Date.now()) {
  if (!h?.primaryOK||!h.backupOK||h.active!==s.wan||h.name!==s.otherWan||
      !(Math.abs(now-h.checkedAt)<30000)||![h.primaryGateway,h.gateway].every(isIPv4)) return [];
  const via=(gw,dev,w)=>['nexthop','via',gw,'dev',dev,'weight',String(w)];
  return [
    ['route','default','table','30806','proto','196',...via(h.primaryGateway,s.wan,s.primary),...via(h.gateway,h.name,s.backup)],
    ['rule','priority','30805','iif',s.lan,'lookup','main','suppress_prefixlength','0'],
    ['rule','priority','30806','iif',s.lan,'lookup','30806']
  ];
}
const ip=(...args)=>require('node:child_process').execFileSync('/usr/sbin/ip',['-4',...args],{encoding:'utf8',stdio:'pipe',timeout:3000});
function reset() {
  const prior=read(file);
  if (!prior) return;
  for (const [kind,...args] of prior.reverse()) {
    try { ip(kind,'del',...args); }
    catch (e) {
      if (!/No such (process|file or directory)|Cannot find device/.test(String(e.stderr))) throw e;
    }
  }
  fs.unlinkSync(file);
}
function health(s) {
  const next=rows(s,read('/run/firewalla-network/wan-health.json'));
  if (JSON.stringify(next)!==JSON.stringify(read(file)||[])) {
    reset();
    if (next.length) {
      if (JSON.parse(ip('-j','rule')).some(r=>[30805,30806].includes(r.priority))||
          JSON.parse(ip('-j','route','show','table','all')).some(r=>+r.table===30806))
        throw Error('Weighted routing priorities occupied');
      require('./addressing').save(file,JSON.stringify(next));
      try {for (const [kind,...args] of next) ip(kind,'add',...args);}
      catch(e) {reset();throw e;}
    }
  }
  return {healthy:!!next.length,message:next.length?'Balanced · '+s.primary+':'+s.backup:'Using normal failover'};
}
module.exports={form,validate,rows,reset,health,launch:()=>null,rules:()=>[]};
