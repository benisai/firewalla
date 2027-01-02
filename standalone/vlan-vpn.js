'use strict';
const fs=require('node:fs'),net=require('node:net');
const slots=[1];
const base='/etc/firewalla/',run='/run/firewalla-network/';
const state=n=>base+'service-vpn'+n+'.json';
const read=f=>fs.existsSync(f)?JSON.parse(fs.readFileSync(f)):null;
const dev=n=>'fwout'+n;
const active=()=>slots.map(n=>read(state(n))).filter(s=>s?.enabled);
function parse(text,ctx) {
  const wg=require('./wireguard'),raw=require('../extension/vpnclient/wgProfile').convertPlainTextToJson(text);
  const v6=raw.addresses.filter(a=>net.isIPv6(a.split('/')[0]));
  const v4=raw.addresses.filter(a=>net.isIPv4(a.split('/')[0]));
  const routes=raw.peers[0]?.allowedIPs||[];
  if (v4.length!==1||v6.length>1||raw.addresses.length!==v4.length+v6.length||
      (v6.length&&(!/^[a-f0-9:]+(\/\d{1,3})?$/i.test(v6[0])||/^(::|fe[89ab]|ff)/i.test(v6[0])))||
      !routes.includes('0.0.0.0/0')||!!v6.length!==routes.includes('::/0')||routes.length!==1+v6.length)
    throw Error('Expected a full tunnel profile with one IPv4 and optional IPv6 address');
  const profile=wg.parseProfile(text.replace(/^\s*Address\s*=.*$/im,'Address = '+v4[0])
    .replace(/^\s*AllowedIPs\s*=.*$/im,'AllowedIPs = 0.0.0.0/0'));
  const value=wg.checkClient({...wg.client.empty,...profile.value,keepalive:25},
    {networks:ctx.links.map(l=>l.network)});
  if (!net.isIPv4(value.endpoint)) throw Error('Use a numeric IPv4 endpoint');
  return {...profile,value,v6:v6[0]?.split('/')[0],dns:raw.dns.find(net.isIPv4)};
}
function load(n,ctx) {
  const path=base+'vpn'+n+'.conf';
  try {
    const stat=fs.lstatSync(path);
    if (stat.uid!==0||(stat.mode&0o077)||!stat.isFile()||stat.size>16384) throw Error();
    return parse(fs.readFileSync(path,'utf8'),ctx);
  } catch {throw Error('Check root-only '+path+' and full tunnel settings');}
}
function guard(s,online) {
  if (!slots.includes(s.slot)||!/^fwv[1-9]\d{0,3}$/.test(s.lan)) throw Error('Invalid VPN interface');
  const t='inet fw_vpn'+s.slot,from='iifname "'+s.lan+'" ',via='oifname "'+dev(s.slot)+'" ';
  const lines=['create table '+t];
  const chain=(name,hook)=>lines.push('add chain '+t+' '+name+' { '+hook+'; policy accept; }');
  const rule=(name,expr)=>lines.push('add rule '+t+' '+name+' '+expr);
  if (s.strict) {
    chain('protect','type filter hook forward priority -20');
    if (online) rule('protect',from+via+'return');
    rule('protect',from+'drop');
  }
  if (s.dns&&(online||s.strict)) {
    if (!net.isIPv4(s.dns)) throw Error('Invalid DNS');
    chain('dns','type nat hook prerouting priority -120');
    rule('dns',from+'meta nfproto ipv4 meta l4proto { tcp, udp } th dport 53 dnat ip to '+s.dns);
    chain('local','type filter hook input priority -20');
    rule('local',from+'meta l4proto { tcp, udp } th dport 53 drop');
  }
  if (s.dual) {
    chain('masq','type nat hook postrouting priority 99');
    rule('masq',from+via+'meta nfproto ipv6 masquerade');
  }
  return lines.length>1?lines.join('\n')+'\n':null;
}
function protect(n,s,online=false) {
  const {classifier,nft}=require('./policy-routing');
  classifier('fw_vpn'+n,run+'vpn'+n+'.owner',nft,['inet'])(s?guard(s,online):null);
}
function beforeAddress(l) {
  for (const s of active()) if (s.lan===l.lan&&!fs.existsSync(run+'vpn'+s.slot+'.owner')) protect(s.slot,s);
}
function ipv6(spec,nets,profiles=active()) {
  for (const s of profiles) if (s.dual) {
    const link=[...nets.values()].find(l=>l.lan===s.lan);
    if (!link||!slots.includes(s.slot)) continue;
    const {lan,network}=link,v=dev(s.slot);
    spec.lines.splice(spec.lines.lastIndexOf('-A FW6_ROUTE -j DROP'),0,
      '-A FW6_ROUTE -i '+lan+' -o '+v+' -s '+network+' -m conntrack --ctdir ORIGINAL --ctstate NEW,ESTABLISHED -j ACCEPT',
      '-A FW6_ROUTE -i '+v+' -o '+lan+' -d '+network+' -m conntrack --ctdir REPLY --ctstate ESTABLISHED,RELATED -j ACCEPT');
  }
}
function routes(s) {
  const t=String(30600+s.slot);
  return (s.dual?['-4','-6']:['-4']).flatMap(af=>[
    [af,'route','default','dev',dev(s.slot),'table',t,'proto','196'],
    [af,'rule','priority',t,'iif',s.lan,'lookup',t]]);
}
function service(n) {
  const name=dev(n),root='/run/firewalla-extra-vpn'+n+'/',file=root+'owner',journal=root+'routes';
  const form=()=>({title:'VLAN VPN '+n,note:'Install /etc/firewalla/vpn'+n+'.conf first. WireGuard full tunnel. Tunnel DNS uses the profile IPv4 resolver instead of router filtering. Kill switch blocks other forwarded paths, including unsupported IPv6. Disable before changing VLAN.',
    fields:[['lan','Routed VLAN','vlan'],['resolver','DNS',[['tunnel','Tunnel'],['router','Router']]],['strict','Kill switch','check']]});
  function validate({lan,resolver,strict},ctx,old={}) {
    const link=require('./services').link(ctx,lan);
    if (!link.vid||!['router','tunnel'].includes(resolver)||typeof strict!=='boolean'||(old.enabled&&old.lan!==lan)||
        active().some(s=>s.slot!==n&&s.lan===lan)||read(base+'service-guest.json')?.lan===lan)
      throw Error('Select a free routed VLAN');
    const profile=load(n,ctx);
    if (resolver==='tunnel'&&(!profile.dns||ctx.links.some(l=>l.gateway===profile.dns))) throw Error('Expected tunnel DNS IPv4');
    if (strict&&resolver!=='tunnel') throw Error('Choose tunnel DNS with the kill switch');
    return {slot:n,lan,resolver,dns:resolver==='tunnel'?profile.dns:null,strict,dual:!!profile.v6};
  }
  function dropRoutes() {
    const ip=require('./wireguard').ip;
    const rows=read(journal);
    if (!rows) return;
    for (const [af,kind,...args] of rows.reverse()) {
      try {ip(af,kind,'del',...args);}
      catch(e) {if (!/No such (process|file or directory)|Cannot find device/.test(String(e.stderr))) throw e;}
    }
    fs.unlinkSync(journal);
  }
  function reset() {
    const wg=require('./wireguard'),old=read(file);
    const saved=read(state(n));
    if (saved?.enabled) protect(n,saved);
    dropRoutes();
    if (!old) return;
    if (fs.existsSync('/sys/class/net/'+name)) {
      const link=JSON.parse(wg.ip('-j','link','show',name))[0];
      if (link.ifindex!==old.index||link.ifalias!==old.alias) throw Error('VPN identity changed');
      wg.ip('link','delete',name);
    }
    fs.unlinkSync(file);
  }
  function launch(s,ctx) {
    protect(n,s);
    const wg=require('./wireguard'),ip=wg.ip,p=load(n,ctx),v=p.value;
    if (!!p.v6!==s.dual||(s.dns&&s.dns!==p.dns)) throw Error('Reapply the updated profile');
    require('./routed-lan').guards();
    const alias='openwalla-'+require('node:crypto').randomUUID();
    ip('link','add',name,'type','wireguard');
    try {
      ip('link','set',name,'alias',alias);
      const index=JSON.parse(ip('-j','link','show',name))[0].ifindex;
      require('./addressing').save(file,JSON.stringify({index,alias}));
      wg.configure({dev:name,peers:[{publicKey:v.publicKey,allowedIPs:p.v6?['0.0.0.0/0','::/0']:v.allowedIPs,
        endpoint:v.endpoint+':'+v.port,persistentKeepalive:25}]},{...p,pskPeer:v.publicKey},undefined,root);
      fs.writeFileSync('/proc/sys/net/ipv4/conf/'+name+'/rp_filter','2\n');
      ip('address','add',v.address+'/32','dev',name);
      if (p.v6) ip('-6','address','add',p.v6+'/128','dev',name);
      ip('link','set',name,'mtu','1280','up');
    } catch(e) {ip('link','delete',name);throw e;}
    return null;
  }
  function health(s,dir,runCommand) {
    const latest=runCommand('/usr/bin/wg','show',name,'latest-handshakes').split(/\s+/)[1];
    const healthy=!!require('../extension/vpnclient/wgProfile').recent({persistentKeepalive:25},latest);
    if (!healthy&&fs.existsSync(journal)) {protect(n,s);dropRoutes();}
    return {healthy,message:healthy?s.lan+' · '+name+(s.dual?' · dual stack':' · IPv4'):s.strict?'Waiting · traffic blocked':'Waiting · normal routing'};
  }
  function ready(live,s) {
    if (!live.healthy||fs.existsSync(journal)) return;
    const ip=require('./wireguard').ip,rows=routes(s),t=30600+n;
    for (const af of new Set(rows.map(r=>r[0]))) {
      if (JSON.parse(ip(af,'-j','rule')).some(r=>r.priority===t)||
          JSON.parse(ip(af,'-j','route','show','table','all')).some(r=>+r.table===t)) throw Error('VPN route collision');
    }
    require('./addressing').save(journal,JSON.stringify(rows));
    for (const [af,kind,...args] of rows) ip(af,kind,'add',...args);
    protect(n,s,true);
  }
  function rules(s,ctx) {
    const p=require('./wireguard').clientPlan({allowedIPs:[]},{plan:require('./services').link(ctx,s.lan)},name);
    return [...p.filter.map(row=>['filter',...row]),...p.nat.map(row=>['nat','POSTROUTING',...row])];
  }
  return {form,validate,launch,reset,health,ready,rules,remove:()=>protect(n,null),vpn:true,
    binary:'/usr/bin/wg',missing:'Install wireguard-tools first'};
}
module.exports={parse,guard,ipv6,active,beforeAddress,routes,service};
