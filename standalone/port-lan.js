'use strict';
const fs=require('node:fs');
const name='fwports0',root='/run/firewalla-extra-ports/',owner=root+'owner';
const ip=(...args)=>require('node:child_process').execFileSync('/usr/sbin/ip',args,{encoding:'utf8',timeout:3000,stdio:'pipe'});
function inventory() {
  return JSON.parse(ip('-j','address','show')).map(l=>{
    const dir='/sys/class/net/'+l.ifname;
    return {...l,physical:fs.existsSync(dir+'/device')&&!fs.existsSync(dir+'/wireless')&&
      !fs.readdirSync(dir).some(f=>f.startsWith('upper_'))};
  });
}
function candidates(ctx,links) {
  const used=new Set([ctx.wan,ctx.backup,...ctx.links.map(l=>l.lan)]);
  return links.filter(l=>l.physical&&l.link_type==='ether'&&!l.master&&!l.addr_info.length&&
    !used.has(l.ifname)&&!l.flags.includes('UP')&&/^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(l.ifname)&&
    !links.some(other=>other.link===l.ifname));
}
function form(ctx) {
  const options=candidates(ctx,inventory()).map(l=>[l.ifname,l.ifname+' · '+l.address]);
  return {title:'Bridge or bond',note:'Requires two spare, unmanaged, down Ethernet ports. Creates an isolated IPv4 LAN with DHCP .100–249. Configure both switch ports for LACP before using 802.3ad. Disable before editing.',
    fields:[['mode','Mode',[['bridge','Bridge · STP'],['active-backup','Bond · active-backup'],['802.3ad','Bond · LACP']]],
      ['first','Port 1',options],['second','Port 2',options],['gateway','LAN gateway /24','text','192.168.88.1']]};
}
function plan(s,ctx,routes=[]) {
  const prefix=s.gateway.split('.').slice(0,3).join('.')+'.';
  const ipv4={gateway:s.gateway,from:prefix+'100',to:prefix+'249'};
  const [p]=require('../firerouter/core/vlan_lan').validate({items:[{vid:1,ipv4}]},ctx.wan,
    [...routes.filter(r=>r.dev!==name).map(r=>({dst:r.dst})),...ctx.links.map(l=>({dst:l.network}))]);
  const adapt=v=>v.replaceAll(p.lan,name).replaceAll(p.root,root+'lan');
  return {dnsmasq:adapt(p.dnsmasq),filter:p.filter.map(row=>row.map(adapt)),nat:p.nat.map(adapt)};
}
function validate({mode,first,second,gateway},ctx,old={},links=inventory(),routes=require('./routed-lan').routes()) {
  if (old.enabled||!['bridge','active-backup','802.3ad'].includes(mode)||first===second||links.some(l=>l.ifname===name))
    throw Error('Disable the previous link and choose two spare ports');
  const ports=candidates(ctx,links);
  const members=[first,second].map(dev=>{
    const port=ports.find(l=>l.ifname===dev);
    if (!port) throw Error('Expected an unused, down physical Ethernet port');
    return {dev,mac:port.address,index:port.ifindex};
  });
  plan({gateway},ctx,routes);
  return {mode,first,second,gateway,members};
}
function create(mode) {
  return ['link','add','name',name,'type',...(mode==='bridge'?['bridge','stp_state','1']:['bond','mode',mode,'miimon','100'])];
}
function reset() {
  if (!fs.existsSync(owner)) return;
  const {index,members,alias}=JSON.parse(fs.readFileSync(owner));
  const all=inventory(),parent=all.find(l=>l.ifname===name);
  if (parent&&(parent.ifindex!==index||fs.readFileSync('/sys/class/net/'+name+'/ifalias','utf8').trim()!==alias||
      all.some(l=>l.master===name&&!members.some(m=>m.dev===l.ifname&&m.index===l.ifindex)))) throw Error('Port ownership changed');
  if (parent) {
    for (const m of members) if (all.some(l=>l.master===name&&l.ifname===m.dev&&l.ifindex===m.index)) {
      ip('link','set',m.dev,'down');
      ip('link','set',m.dev,'nomaster');
    }
    ip('link','delete',name);
  }
  fs.unlinkSync(owner);
}
function launch(s,ctx,dir,spawn) {
  const {members}=validate(s,ctx);
  if (members.some((m,i)=>m.mac!==s.members[i].mac)) throw Error('Port identity changed');
  const conf=dir+'dnsmasq.conf';
  fs.writeFileSync(conf,plan(s,ctx).dnsmasq,{mode:0o600});
  const alias='openwalla-'+require('node:crypto').randomUUID();
  ip(...create(s.mode));
  try {
    ip('link','set',name,'alias',alias);
    const index=inventory().find(l=>l.ifname===name).ifindex;
    require('./addressing').save(owner,JSON.stringify({index,alias,members}));
  } catch(e) {ip('link','delete',name);throw e;}
  for (const {dev} of members) {
    ip('link','set',dev,'master',name);
    ip('link','set',dev,'up');
  }
  ip('address','add',s.gateway+'/24','dev',name);
  ip('link','set',name,'up');
  return spawn('/usr/sbin/dnsmasq',['--keep-in-foreground','--conf-file='+conf],{stdio:'inherit'});
}
function rules(s,ctx) {
  const p=plan(s,ctx);
  return [...p.filter.map(row=>['filter',...row]),['nat','POSTROUTING',...p.nat]];
}
function health(s) {
  const all=inventory(),ok=s.members.every(m=>all.some(l=>l.master===name&&l.ifname===m.dev));
  return {healthy:ok,message:s.mode+' · '+s.first+' + '+s.second+' · '+s.gateway+(ok?'':' · check ports')};
}
module.exports={form,validate,candidates,plan,create,launch,rules,health,reset};
