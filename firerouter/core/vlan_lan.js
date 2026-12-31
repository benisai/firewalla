'use strict';

const {Address4}=require('ip-address');
const {isIPv4}=require('node:net');
const {render}=require('./ubuntu');
const forwarding=require('./forwarding');
const masquerade=require('../plugins/nat/masquerade');

function plan(v,wan) {
  const {vid,ipv4}=v;
  if (!Number.isInteger(vid) || vid<1 || vid>4094 || !ipv4 ||
      Object.keys(ipv4).length!==3 || ![ipv4.gateway,ipv4.from,ipv4.to].every(isIPv4) ||
      typeof wan!=='string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(wan))
    throw Error('Invalid VLAN IPv4 settings');
  const {gateway,from,to}=ipv4;
  const lan='fwv'+vid;
  // Apply the same gateway, private subnet, pool and DHCP validation as the main LAN.
  const profile=render({
    interface:{phy:{
      [wan]:{enabled:true,meta:{type:'wan'},dhcp:true},
      [lan]:{enabled:true,meta:{type:'lan'},ipv4:gateway+'/24'}
    }},
    routing:{global:{default:{viaIntf:wan}}},
    dhcp:{[lan]:{gateway,subnetMask:'255.255.255.0',range:{from,to},nameservers:[gateway],lease:86400}},
    dns:{[lan]:{useNameserversFromWAN:true}},nat:{lan_wan:{in:lan,out:wan}}
  });
  const {network}=profile;
  const root='/run/firewalla-network/vlan-'+vid;
  const dnsmasq=profile.dnsmasq.replace('/run/firewalla-network/leases',root+'.leases')
    .replace('/run/firewalla-network/dnsmasq.pid',root+'.pid');
  const input=[
    ['-i',lan,'-p','udp','--sport','68','--dport','67','-j','RETURN'],
    ...['udp','tcp'].map(p=>['-i',lan,'-s',network,'-d',gateway,'-p',p,'--dport','53','-j','RETURN']),
    ['-i',lan,'-s',network,'-d',gateway,'-p','icmp','--icmp-type','echo-request','-m','limit','--limit','10/sec','-j','RETURN']
  ];
  // The base chain already has a terminal DROP. Only admit traffic to the WAN.
  const filter=[...input.map(a=>['FIREWALLA_IN',...a]),
    ...forwarding(profile).slice(0,-1).map(a=>['FIREWALLA_FWD',...a])];
  return {lan,wan,vid,network,gateway,dnsmasq,root,filter,nat:masquerade(network,wan,'firewalla-'+lan)};
}

function validate(state,wan,routes) {
  const networks=new Set();
  return state.items.filter(v=>v.ipv4).map(v=>{
    const p=plan(v,wan);
    if (networks.has(p.network)) throw Error('Duplicate VLAN subnet');
    networks.add(p.network);
    const subnet=new Address4(p.network);
    for (const route of routes) {
      if (!route.dst || route.dst==='default' || route.dst==='0.0.0.0/0') continue;
      if (route.dev===p.lan && route.protocol==='kernel' && route.dst===p.network) continue;
      const existing=new Address4(route.dst);
      if (!existing.isValid() || existing.isInSubnet(subnet) || subnet.isInSubnet(existing))
        throw Error('VLAN subnet conflicts with an existing route');
    }
    return p;
  });
}
module.exports={plan,validate};
