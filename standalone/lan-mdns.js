'use strict';
const fs=require('node:fs');
const form=()=>({title:'Bonjour discovery',note:'Reflect IPv4 mDNS between two networks. Use Segmentation for separate service access rules.',
  fields:[['lan','First network','lan'],['other','Second network','lan']]});
function validate({lan,other},ctx) {
  const {link}=require('./services');
  const a=link(ctx,lan),b=link(ctx,other);
  if (a===b) throw Error('Choose two different networks');
  return {lan:a.lan,other:b.lan};
}
function render(s,ctx) {
  const {lan,other}=validate(s,ctx);
  return fs.readFileSync(__dirname+'/../firerouter/plugins/mdns_reflector/default_avahi_daemon_config','utf8')
    .replace('#ENABLED_INTERFACES#',lan+','+other)
    .replace('use-ipv6=yes','use-ipv6=no')
    .replace('[server]','[server]\nenable-dbus=no\ncheck-response-ttl=yes')
    .replace('[publish]','[publish]\ndisable-publishing=yes')
    .replace('enable-wide-area=yes','enable-wide-area=no');
}
function launch(s,ctx,root,spawn) {
  const conf=root+'avahi.conf';
  fs.writeFileSync(conf,render(s,ctx));
  return spawn('/usr/sbin/avahi-daemon',['--no-chroot','--file='+conf],{stdio:'inherit'});
}
function rules(s,ctx) {
  return [s.lan,s.other].map(name=>{
    const l=require('./services').link(ctx,name);
    return ['filter','FIREWALLA_IN','-i',l.lan,'-s',l.network,'-d','224.0.0.251','-p','udp','--dport','5353','-m','ttl','--ttl-eq','255','-j','RETURN'];
  });
}
module.exports={form,validate,render,launch,rules,health:s=>({healthy:true,message:s.lan+' ↔ '+s.other}),
  binary:'/usr/sbin/avahi-daemon',missing:'Install Phase 14 services first.'};
