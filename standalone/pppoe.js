'use strict';
const fs=require('node:fs'),{isIPv4}=require('node:net');
const root='/run/firewalla-extra-pppoe/',name='fwppp0';
const binary='/usr/sbin/pppd';
const form=ctx=>({title:'PPPoE WAN',note:'Main LAN IPv4 only. Keep the physical management uplink. Save ISP credentials with --pppoe-credentials first. Traffic falls back to normal routing on failure. Checks ping 1.1.1.1 and 8.8.8.8.',
  fields:[['wan','Physical WAN',[[ctx.wan,ctx.wan]]],['mtu','MTU (1280–1492)','number','1492']]});
function validate({wan,mtu},ctx) {
  if (wan!==ctx.wan||!/^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(wan)||!/^\d{4}$/.test(mtu)||+mtu<1280||+mtu>1492)
    throw Error('Check physical WAN and MTU');
  return {wan,mtu:+mtu,lan:ctx.links[0].lan};
}
function render(s,user,password,plugin) {
  // FireRouter PPPoEInterfacePlugin: one quoted pppd word, literal substitution.
  function word(value) {
    if (!value||Buffer.byteLength(value)>128||/[\x00-\x1f\x7f]/.test(value)) throw Error('Invalid ISP credentials');
    return value.replace(/([\\'])/g,"\\$1");
  }
  const values={USERNAME:word(user),PASSWORD:word(password),INTF:'nic-'+s.wan,MTU:s.mtu,MRU:s.mtu,LINKNAME:name};
  return fs.readFileSync(__dirname+'/../firerouter/etc/ppp.conf.template','utf8')
    .replace(/^(usepeerdns|ktune|unit 0)$/gm,'').replace('rp-pppoe.so',plugin)
    .replace(/#(USERNAME|PASSWORD|INTF|MRU|MTU|LINKNAME)#/g,(_,key)=>values[key])+'\nnoipv6\n';
}
function launch(s,ctx,dir,spawn) {
  validate(s,ctx);
  if (fs.existsSync('/sys/class/net/'+name)) throw Error('PPPoE name occupied');
  const [user,pass]=fs.readFileSync('/etc/firewalla/pppoe.credentials','utf8').split('\n');
  const plugin=fs.readdirSync('/usr/lib/pppd',{recursive:true}).some(p=>p.endsWith('/pppoe.so'))?'pppoe.so':'rp-pppoe.so';
  fs.writeFileSync(dir+'options',render(s,user,pass,plugin),{mode:0o600});
  return spawn(binary,['nodetach','file',dir+'options'],{stdio:'ignore'});
}
function controller(probe) {
  const table=probe?30821:30823;
  return require('./standby').controller(undefined,root+(probe?'probe':'lan'),p=>[
    ['route','default','via',p.gateway,'dev',name,'table',String(table),'proto','196'],
    ['rule','priority',String(table-1),'lookup','main','suppress_prefixlength','0'],
    ['rule','priority',String(table),...(probe?['oif',name]:['iif',p.lan]),'lookup',String(table)]
  ],table);
}
function reset() {controller(false).reset();controller(true).reset();}
function health(s,dir,run) {
  const down={healthy:false,message:'Normal route · waiting for verified PPPoE'};
  try {
    const peer=JSON.parse(run('/usr/sbin/ip','-j','-4','address','show','dev',name))[0].addr_info.find(a=>isIPv4(a.address));
    if (!peer) throw Error('No peer');
    const path={name,gateway:peer.address,lan:s.lan};
    controller(true).route(path);
    for (const target of ['1.1.1.1','8.8.8.8']) {
      try {
        run('/usr/bin/ping','-4','-n','-c','1','-I',name,'-W','2',target);
        return {healthy:true,path,message:'Connected · '+peer.local+' · '+s.lan};
      } catch {}
    }
  } catch {}
  reset();
  return down;
}
function rules(s,ctx) {
  const {filter,nat}=require('../firerouter/core/standby').extra([require('./services').link(ctx,s.lan)],name);
  return [...filter.map(row=>['filter',...row]),...nat.map(row=>['nat','POSTROUTING',...row])];
}
module.exports={form,validate,render,launch,health,rules,reset,binary,missing:'Install the Phase 15 PPP package.',
  ready:live=>{if(live.healthy) controller(false).route(live.path);}};
