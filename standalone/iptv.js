'use strict';
const fs=require('node:fs');
const {Address4}=require('ip-address');
const form=ctx=>({title:'IPTV multicast',note:'Route only the selected UDP streams to one network. Enter the provider source prefix and a multicast prefix in 232/8 or 239/8.',
  fields:[['wan','Upstream',[[ctx.wan,'Primary WAN · '+ctx.wan]]],['lan','Downstream','lan'],
    ['source','Provider source CIDR','text'],['groups','Multicast CIDR','text'],['quick','Quick leave for a single receiver','check']]});
function validate({wan,lan,source,groups,quick},ctx) {
  require('./services').link(ctx,lan);
  if (wan!==ctx.wan||!wan||!/^[a-zA-Z0-9_.-]{1,15}$/.test(wan)) throw Error('Choose the primary WAN');
  const upstream=require('./addressing').destination(source);
  for (const l of ctx.links) {
    const net=new Address4(l.network);
    if (upstream.isInSubnet(net)||net.isInSubnet(upstream)) throw Error('Provider range overlaps a LAN');
  }
  if (typeof groups!=='string'||! /^(232|239)\.\d+\.\d+\.\d+\/(?:[89]|[12]\d|3[0-2])$/.test(groups)||
      !require('node:net').isIPv4(groups.split('/')[0])||new Address4(groups).startAddress().correctForm()!==groups.split('/')[0])
    throw Error('Use an aligned multicast prefix');
  return {wan,lan,source,groups,quick:!!quick};
}
// FireRouter igmp_proxy_plugin phyint, altnet and explicit disabled peers.
function render(s,ctx,names) {
  const {lan,wan,source,quick}=validate(s,ctx);
  const lines=quick?['quickleave']:[];
  lines.push('phyint '+wan+' upstream ratelimit 0 threshold 1','    altnet '+source,
    'phyint '+lan+' downstream ratelimit 0 threshold 1');
  for (const name of names) if (name!==wan&&name!==lan&&/^[a-zA-Z0-9_.-]{1,15}$/.test(name))
    lines.push('phyint '+name+' disabled');
  return lines.join('\n')+'\n';
}
function launch(s,ctx,root,spawn) {
  const names=fs.readdirSync('/sys/class/net');
  if (![s.lan,s.wan].every(n=>names.includes(n))) throw Error('Waiting for IPTV interfaces');
  fs.writeFileSync(root+'proxy.conf',render(s,ctx,names));
  return spawn('/usr/sbin/igmpproxy',['-d',root+'proxy.conf'],{stdio:'inherit'});
}
function rules(s,ctx) {
  const {wan,lan,source,groups}=validate(s,ctx);
  const igmp=['-p','2','-d','224.0.0.0/4','-m','ttl','--ttl-eq','1','-j','RETURN'];
  return [['filter','FIREWALLA_IN','-i',wan,...igmp],
    ['filter','FIREWALLA_IN','-i',lan,'-s',require('./services').link(ctx,lan).network,...igmp],
    ['filter','FIREWALLA_FWD','-i',wan,'-o',lan,'-s',source,'-d',groups,'-p','udp','-j','ACCEPT']];
}
module.exports={form,validate,render,launch,rules,health:s=>({healthy:true,message:s.wan+' → '+s.lan+' · '+s.groups}),
  binary:'/usr/sbin/igmpproxy',missing:'Install the Ubuntu igmpproxy package.'};
