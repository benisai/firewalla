'use strict';
const fs=require('node:fs');
const ids=['time','vpn1','vpn2','vpn3','ports','balance','pppoe','publicip','radius','guest','iptv','mdns'];
const read=p=>fs.existsSync(p)?JSON.parse(fs.readFileSync(p)):null;
function bindings(id,s,ctx,lines,pid) {
  const ip=ctx.links.find(l=>l.lan===s.lan)?.gateway;
  const endpoints={guest:[['tcp',ip,8890]],radius:[['udp',ip,1812]],mdns:[['udp','0.0.0.0',5353]],
    ports:[['tcp',s.gateway,53],['udp',s.gateway,53]],time:[['udp',ip,5123]]};
  return endpoints[id].every(([proto,host,port])=>lines.split('\n').some(line=>{
    const columns=line.trim().split(/\s+/);
    return columns[0]===proto&&columns[4]?.replace(/%[^:]+:/,':')===host+':'+port&&line.includes('pid='+pid+',');
  }));
}
function verify(id,s,ctx,child,run) {
  if (id==='iptv') {
    const rows=fs.readFileSync('/proc/net/ip_mr_vif','utf8').trim().split('\n').map(line=>line.trim().split(/\s+/)[1]);
    return rows.includes(s.wan)&&rows.includes(s.lan);
  }
  if (!['time','guest','mdns','radius','ports'].includes(id)) return true;
  return !!child?.pid&&bindings(id,s,ctx,run('/usr/bin/ss','-4','-H','-lntup'),child.pid);
}
function warnings(now=Date.now(),get=read) {
  const out=[];
  for (const id of ids) {
    const s=get('/etc/firewalla/service-'+id+'.json');
    if (!s?.enabled) continue;
    const live=get('/run/firewalla-extra-'+id+'/status');
    if (!live||live.revision!==s.revision||!(Math.abs(now-live.checkedAt)<45000))
      out.push(id+' unavailable or stale');
    else if (!live.verified||!live.healthy) out.push(id+' degraded');
  }
  return out;
}
module.exports={ids,verify,bindings,warnings};
