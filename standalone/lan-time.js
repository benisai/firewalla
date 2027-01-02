'use strict';
const fs=require('node:fs');
const form=()=>({title:'Network time',note:'Requires chrony. Serve UDP 123 on one LAN. Enable redirection only after synchronization. Redirection pauses if sync is lost.',fields:[
  ['lan','Network','lan'],['source','Upstream NTP server','text','pool.ntp.org'],['redirect','Redirect LAN IPv4 time queries','check']]});
function validate({lan,source,redirect},ctx,old,live) {
  const l=require('./services').link(ctx,lan);
  if (typeof source!=='string'||source.length>253||!/^([a-z0-9][a-z0-9-]*\.)+[a-z0-9]+$/i.test(source)||
      source.startsWith('127.')||ctx.links.some(i=>i.gateway===source)) throw Error('Choose an external time server');
  if (redirect&&(!live.healthy||old.source!==source||old.lan!==l.lan)) throw Error('Wait for this clock to sync first');
  return {lan,source,redirect:!!redirect};
}
function launch(s,ctx,root,spawn) {
  const l=require('./services').link(ctx,s.lan);
  // Keep Ubuntu's clock owner. Run the LAN instance in serve-only (-x) mode.
  fs.writeFileSync(root+'chrony.conf',['pool '+s.source+' iburst','port 5123','bindaddress '+l.gateway,
    'allow '+l.network,'cmdport 5323','bindcmdaddress 127.0.0.1','bindcmdaddress /','pidfile '+root+'chronyd.pid','ratelimit interval 1',''].join('\n'));
  return spawn('/usr/sbin/chronyd',['-4','-d','-x','-u','_chrony','-f',root+'chrony.conf'],{stdio:'inherit'});
}
function health(s,root,run) {
  try {
    const text=run('/usr/bin/chronyc','-n','-h','127.0.0.1','-p','5323','tracking');
    const stratum=Number(/Stratum\s*:\s*(\d+)/.exec(text)?.[1]);
    if (stratum>0&&stratum<16&&/Leap status\s*:\s*Normal/.test(text))
      return {healthy:true,message:'Synchronized · stratum '+stratum+(s.redirect?' · redirecting':'')};
  } catch {}
  return {healthy:false,message:'Waiting for clock sync · redirection off'};
}
function rules(s,ctx,live) {
  const l=require('./services').link(ctx,s.lan);
  const match=['-i',l.lan,'-s',l.network];
  const rule=new (require('../net2/Iptables').Rule)('nat').chn('PREROUTING').pro('udp').dport(123);
  const base=rule.essential().split(' ');
  return [['filter','FIREWALLA_IN',...match,'-d',l.gateway,'-p','udp','--dport','5123','-m','conntrack','--ctstate','DNAT','--ctproto','udp','--ctorigdstport','123','-j','RETURN'],
    ['nat',base[0],...match,...(s.redirect&&live.healthy?[]:['-d',l.gateway]),...base.slice(1),'-j','REDIRECT','--to-ports','5123']];
}
module.exports={form,validate,launch,health,rules,binary:'/usr/sbin/chronyd',missing:'Install chrony on Ubuntu before enabling LAN time.'};
