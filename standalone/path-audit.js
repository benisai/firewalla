'use strict';
// Compare kernel state with the same compilers used for installation. Never call
// the service health loops here: some of them actively switch routes.
const fs=require('node:fs'),{execFileSync}=require('node:child_process');
const vpn=require('./vlan-vpn');
const read=(p,d)=>fs.existsSync(p)?JSON.parse(fs.readFileSync(p)):d;
const cfg='/etc/firewalla/',runtime='/run/firewalla-network/';
const run=(bin,...args)=>execFileSync(bin,args,{encoding:'utf8',timeout:8000,stdio:'pipe'}).trim();
function check(ok,msg) {if(!ok) throw Error('Path audit: '+msg);}
function canonical(text) {
  const rows=JSON.parse(text).nftables.filter(r=>!r.metainfo);
  for (const row of rows) {
    const obj=Object.values(row)[0];
    delete obj.handle;
    if (row.set) {
      if (obj.flags?.includes('timeout')) delete obj.elem; // leases change during the check
      else obj.elem?.sort();
    }
  }
  return JSON.stringify(rows);
}
function guard(tables,family,name,script,device='') {
  const present=tables.includes('table '+family+' '+name);
  check(present===!!script?.trim(),name+' presence differs');
  if (!present) return;
  // Normalize through the installed nft version in a disposable namespace.
  const expected=execFileSync('/usr/bin/unshare',['--net','/bin/sh','-ec',
    'if [ -n "$3" ]; then ip link add dev "$3" type dummy; fi; nft -f -; nft -sj list table "$1" "$2"',
    'check',family,name,device],{input:script,encoding:'utf8',timeout:8000,stdio:'pipe'});
  const actual=run('/usr/sbin/nft','-sj','list','table',family,name);
  check(canonical(expected)===canonical(actual),name+' rules or static members changed');
}
function verifyTable({routes,rules},table,lan,dev) {
  const selected=rules.filter(r=>+r.priority===table||+r.table===table);
  const paths=routes.filter(r=>+r.table===table);
  if (!dev) return check(!paths.length&&!selected.length,'stale VPN table '+table);
  const [r]=selected,[p]=paths;
  check(selected.length===1&&+r.priority===table&&+r.table===table&&r.iif===lan&&
    !r.fwmark&&!r.oif&&(!r.src||r.src==='all')&&(!r.dst||r.dst==='all'),'VPN rule '+table);
  check(paths.length===1&&p.dst==='default'&&p.dev===dev&&!p.gateway&&!p.flags?.includes('linkdown'),'VPN route '+table);
}
function verifyLan(l,addresses,sockets,ipv6) {
  const link=addresses.find(a=>a.ifname===l.lan);
  check(link?.flags.includes('UP')&&link.addr_info.some(a=>a.local===l.gateway&&a.prefixlen===+l.network.split('/')[1]),l.lan+' gateway');
  check(ipv6.every(n=>n.lan!==l.lan||link.addr_info.some(a=>a.local===n.gateway)),l.lan+' IPv6 gateway');
  for (const proto of ['tcp','udp']) check(sockets.some(line=>line.startsWith(proto+' ')&&
    line.split(/\s+/)[4]?.split('%')[0].split(':')[0]===l.gateway&&line.split(/\s+/)[4].endsWith(':53')),l.lan+' '+proto+' DNS');
}
function audit() {
  const ip=(...args)=>JSON.parse(run('/usr/sbin/ip','-j',...args));
  const tables=run('/usr/sbin/nft','list','tables').split('\n');
  const links=require('./addressing').links(),lan=links[0],wan=links.find(l=>l.label==='Primary WAN').lan;
  const get=id=>read(cfg+'service-'+id+'.json',{});
  const ports=get('ports'),addresses=ip('-d','address','show');
  const nets=links.filter(l=>!l.wanOnly);
  if (ports.enabled) {
    const link=addresses.find(l=>l.ifname==='fwports0');
    const owner=read('/run/firewalla-extra-ports/owner',{});
    check(link&&link.ifindex===owner.index&&link.ifalias===owner.alias&&
      link.linkinfo?.info_kind===(ports.mode==='bridge'?'bridge':'bond')&&
      addresses.filter(a=>a.master==='fwports0').map(a=>a.ifname).sort().join()===
      [ports.first,ports.second].sort().join(),'bridge or bond membership');
    nets.push({lan:'fwports0',gateway:ports.gateway,network:ports.gateway+'/24'});
  }
  const sockets=run('/usr/bin/ss','-H','-lntu').split('\n');
  const ipv6=read(runtime+'ipv6.json',{}).networks||[];
  for (const l of nets) verifyLan(l,addresses,sockets,ipv6);
  const q=require('./quarantine');
  guard(tables,'netdev','firewalla_quarantine',q.batch(lan.lan,read(cfg+'device-quarantine.json',[]),false,
    read(cfg+'new-devices.json',q.defaults)),lan.lan);
  const guest=get('guest');
  guard(tables,'inet','firewalla_guest',guest.enabled?require('./guest').guard(nets.find(l=>l.lan===guest.lan),wan):null);
  const families=['-4','-6'].map(af=>({routes:ip(af,'route','show','table','all'),rules:ip(af,'rule','show')}));
  const v4=families[0];
  for (const l of nets) {
    check(v4.routes.some(r=>r.dev===l.lan&&r.dst===(l.lan==='fwports0'?l.gateway.replace(/\.\d+$/,'.0/24'):l.network)),l.lan+' connected route');
  }
  const balance=get('balance'),ppp=get('pppoe');
  const weighted=balance.enabled&&require('./balance').rows(balance,read(runtime+'wan-health.json',{})).length;
  const multipath=v4.routes.filter(r=>+r.table===30806);
  if (weighted) {
    const hops=multipath[0]?.nexthops||multipath[0]?.multipath||[];
    check(multipath.length===1&&hops.length===2&&hops.some(h=>h.dev===wan&&+h.weight===balance.primary)&&
      hops.some(h=>h.dev===balance.otherWan&&+h.weight===balance.backup)&&
      v4.rules.some(r=>+r.priority===30806&&+r.table===30806&&r.iif===lan.lan),'WAN balancing');
  } else check(!multipath.length&&!v4.rules.some(r=>+r.priority===30806),'stale WAN balancing');
  const peer=ppp.enabled&&read('/run/firewalla-extra-pppoe/status',{})?.path;
  const paths=v4.routes.filter(r=>+r.table===30823);
  check(peer?paths.length===1&&paths[0].dev==='fwppp0'&&paths[0].gateway===peer.gateway&&
    v4.rules.some(r=>+r.priority===30823&&r.iif===lan.lan&&+r.table===30823):
    !paths.length&&!v4.rules.some(r=>+r.priority===30823),'PPPoE path');
  for (const slot of [1,2,3]) {
    const s=get('vpn'+slot);
    let selected;
    if (s.enabled) {
      check(s.slot===slot&&nets.some(l=>l.vid&&l.lan===s.lan),'VPN '+slot+' VLAN');
      selected=vpn.select(s,n=>{
        const dev='fwout'+n,link=addresses.find(a=>a.ifname===dev);
        const owner=read('/run/firewalla-extra-vpn'+n+'/owner',{});
        check(get('vpn'+n).enabled&&link&&link.ifalias===owner.alias&&link.ifindex===owner.index,'VPN '+n+' ownership');
        const stamp=run('/usr/bin/wg','show',dev,'latest-handshakes').split(/\s+/)[1];
        return require('../extension/vpnclient/wgProfile').recent({persistentKeepalive:25},stamp);
      });
      if (!selected) console.warn(s.lan+(s.strict?' blocked by kill switch':' using normal routing'));
    }
    guard(tables,'inet','fw_vpn'+slot,s.enabled?vpn.guard(selected||s,!!selected):null);
    families.forEach((state,i)=>verifyTable(state,30600+slot,s.lan,
      selected&&(!i||s.dual)?'fwout'+selected.target:null));
  }
  console.log('Checked interface addresses, DNS sockets, quarantine, guest and VLAN VPN paths for '+nets.map(n=>n.lan).join(', '));
}
module.exports={canonical,verifyTable,verifyLan,audit};
