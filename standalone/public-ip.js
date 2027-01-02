'use strict';
const fs=require('node:fs'),net=require('node:net');
const path='/run/firewalla-extra-publicip/observation';
const form=()=>({title:'WAN address and double NAT',note:'Optional external check. Every 15 minutes, ask OpenDNS for the IPv4 address seen from the primary WAN. Changes appear in Alerts. DNS responses are advisory.',fields:[]});
function local(ip) {
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}
function compare(wan,address,at=Date.now()) {
  if (!net.isIPv4(wan)) return {at,message:'No primary WAN IPv4 · NAT unknown'};
  const carrier=/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./;
  if (!net.isIPv4(address)||local(address)||carrier.test(address)||/^(0|127|169\.254|22[4-9]|23\d|24\d|25[0-5])\./.test(address))
    return {at,wan,message:wan+' · external address unavailable · NAT unknown'};
  const result=wan===address?'No upstream translation observed':carrier.test(wan)?'Possible carrier NAT':
    local(wan)?'Likely double NAT':'Different upstream address · NAT possible';
  return {at,wan,address,healthy:true,message:wan+' → '+address+' · '+result};
}
function observe(name) {
  const ip=require('node:os').networkInterfaces()[name]?.find(i=>i.family==='IPv4')?.address;
  let answer;
  // PublicIPSensor's source-bound OpenDNS lookup, with no HTTP fallback.
  if (ip) try {
    answer=require('node:child_process').execFileSync('/usr/bin/dig',['+short','+time=2','+tries=1','-b',ip,'@208.67.222.222','myip.opendns.com','A'],{timeout:3500,encoding:'utf8'}).trim();
  } catch {}
  fs.writeFileSync(path+'.tmp',JSON.stringify(compare(ip,answer)),{mode:0o644});
  fs.renameSync(path+'.tmp',path);
}
function latest() {
  try {
    const row=JSON.parse(fs.readFileSync(path));
    if (Date.now()-row.at<960000) return row;
  } catch {}
  return {healthy:false,message:'Awaiting WAN observation'};
}
if (require.main===module) {observe(process.argv[2]);setInterval(observe,900000,process.argv[2]);}
module.exports={form,validate:()=>({}),rules:()=>[],health:latest,latest,compare,
  launch:(s,ctx,root,spawn)=>spawn(process.execPath,['--no-addons',__filename,ctx.wan],{stdio:'inherit'})};
