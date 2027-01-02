'use strict';

const {isIPv6}=require('node:net');
const {Address6}=require('ip-address');
const subPrefix=require('../plugins/interface/sub_prefix');

const empty={revision:0,mode:'off',dns:false,wanAddress:'',wanGateway:'',prefix:'',hint:56,vlans:[],rules:[]};
const exact=(o,keys)=>o&&Object.getPrototypeOf(o)===Object.prototype&&
  Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const unicast=ip=>typeof ip==='string'&&/^[0-9a-f:]+$/i.test(ip)&&isIPv6(ip)&&
  /^(?:[23][0-9a-f]{3}|f[cd][0-9a-f]{2}):/i.test(ip);
function cidr(s,min,max) {
  if (typeof s!=='string') throw Error('Invalid IPv6 prefix');
  const [ip,length,...extra]=s.split('/');
  if (!unicast(ip)||extra.length||!/^\d{1,3}$/.test(length)||String(+length)!==length||+length<min||+length>max)
    throw Error('Expected a global or unique-local IPv6 prefix /'+min+' to /'+max);
  const address=new Address6(s);
  if (address.startAddress().correctForm()!==address.correctForm()) throw Error('Use the IPv6 network address');
  return address;
}
function check(s,available) {
  if (!exact(s,Object.keys(empty))||!Number.isSafeInteger(s.revision)||s.revision<0||
      typeof s.dns!=='boolean'||!['off','auto','static'].includes(s.mode)||!Number.isInteger(s.hint)||s.hint<32||s.hint>64||
      !Array.isArray(s.vlans)||s.vlans.length>32||!Array.isArray(s.rules)||s.rules.length>64)
    throw Error('Invalid IPv6 configuration');
  if (s.mode==='static') cidr(s.prefix,32,64);
  else if (s.prefix!=='') throw Error('Unexpected static prefix');
  if (s.wanAddress!==''||s.wanGateway!=='') {
    const [ip,len,...other]=typeof s.wanAddress==='string'?s.wanAddress.split('/'):[];
    const gw=s.wanGateway;
    if (s.mode!=='static'||other.length||!unicast(ip)||!/^([1-9]|[1-9][0-9]|1[01][0-9]|12[0-8])$/.test(len)||
        typeof gw!=='string'||!isIPv6(gw)||!/^[a-f0-9:]+$/i.test(gw)) throw Error('Invalid WAN IPv6 address or gateway');
    const iface=new Address6(s.wanAddress),target=new Address6(gw),delegated=new Address6(s.prefix);
    if (iface.isInSubnet(delegated)||delegated.isInSubnet(iface)||iface.correctForm()===target.correctForm()||
        !(target.isInSubnet(new Address6('fe80::/10'))||unicast(gw)&&target.isInSubnet(iface)))
      throw Error('Use a distinct WAN network and an on-link gateway');
  }
  const ids=new Set([0]),slots=new Set([0]);
  for (const entry of s.vlans) {
    if (!exact(entry,['vid','slot'])||!Number.isInteger(entry.vid)||!available.includes(entry.vid)||
        ids.has(entry.vid)||!Number.isInteger(entry.slot)||entry.slot<1||entry.slot>65535||
        slots.has(entry.slot)||!subPrefix(s.mode==='static'?s.prefix:'::/'+s.hint,entry.slot))
      throw Error('Choose a routed VLAN and a unique subnet number that fits the prefix');
    ids.add(entry.vid);
    slots.add(entry.slot);
  }
  const seen=new Set();
  for (const rule of s.rules) {
    if (!exact(rule,['direction','vid','host','remote','protocol','port'])||!ids.has(rule.vid)||
        !['in','out'].includes(rule.direction)||!['tcp','udp'].includes(rule.protocol)||
        !Number.isInteger(rule.port)||rule.port<1||rule.port>65535||!unicast(rule.host)||
        rule.host!==new Address6(rule.host).correctForm()) throw Error('Choose a LAN, canonical IPv6 host and service port');
    if (rule.remote!=='') cidr(rule.remote,1,128);
    const key=Object.keys(rule).sort().map(k=>rule[k]).join('|');
    if (seen.has(key)) throw Error('Duplicate IPv6 rule');
    seen.add(key);
  }
  return s;
}
function networks(plan,s) {
  return [{vid:0,slot:0,lan:plan.lan},...s.vlans.map(v=>({...v,lan:'fwv'+v.vid}))];
}
// Write only volatile networkd fragments. Netplan still owns both physical ports.
function files(plan,s) {
  const result={};
  if (s.mode==='off') return result;
  const drop=name=>'10-netplan-'+name+'.network.d/90-firewalla-ipv6.conf';
  const auto=s.mode==='auto';
  result[drop(plan.wan)]=['[Network]','IPv6AcceptRA='+(s.wanAddress?'no':'yes'),'LinkLocalAddressing=ipv6',
    ...(s.wanAddress?['DHCP='+(plan.auto?'ipv4':'no'),'Address='+s.wanAddress,'[Route]','Destination=::/0','Gateway='+s.wanGateway]:[]),
    ...(auto?['DHCP='+(plan.auto?'yes':'ipv6'),'[DHCPv6]','WithoutRA=solicit','PrefixDelegationHint=::/'+s.hint]:[]),''].join('\n');
  for (const {vid,slot,lan} of networks(plan,s)) {
    const file=vid?'09-firewalla-'+lan+'.network':drop(lan);
    const rows=vid?['[Match]','Name='+lan,'Kind=vlan','[Link]','ActivationPolicy=manual','RequiredForOnline=no',
      '[Network]','KeepConfiguration=yes']:['[Network]'];
    rows.push('IPv6AcceptRA=no','LinkLocalAddressing=ipv6','IPv6SendRA=yes');
    if (auto) rows.push('DHCPPrefixDelegation=yes','[DHCPPrefixDelegation]','UplinkInterface='+plan.wan,
      'SubnetId=0x'+slot.toString(16),'Announce=yes','Assign=yes','Token=::1','ManageTemporaryAddress=no');
    else {
      const prefix=subPrefix(s.prefix,slot);
      rows.push('Address='+prefix.replace('/64','1/64'),'[IPv6Prefix]','Prefix='+prefix,'OnLink=yes','AddressAutoconfiguration=yes');
    }
    rows.push('[IPv6SendRA]',...(s.dns?['EmitDNS=yes','DNS=_link_local']:['EmitDNS=no']),'EmitDomains=no','');
    result[file]=rows.join('\n');
  }
  return result;
}
function active(plan,s,addresses,online) {
  const result=new Map(),seen=new Set();
  for (const p of networks(plan,s)) {
    if (p.vid&&!online(p.vid)) continue;
    const info=addresses.find(a=>a.ifname===p.lan)?.addr_info||[];
    const candidates=info.filter(a=>a.prefixlen===64&&unicast(a.local)&&!a.tentative&&!a.dadfailed&&!a.deprecated&&a.preferred_life_time!==0);
    for (const a of candidates) {
      const network=new Address6(a.local+'/64').startAddress().correctForm()+'/64';
      if (a.local!==network.replace('/64','1') || (s.mode==='static'&&network!==subPrefix(s.prefix,p.slot))) continue;
      if (seen.has(network)) throw Error('Duplicate downstream IPv6 network');
      seen.add(network);
      result.set(p.vid,{...p,network,gateway:a.local});
      break;
    }
  }
  return result;
}
function matches(p,host) {
  return !!p&&host!==p.gateway&&new Address6(host).isInSubnet(new Address6(p.network))&&host!==p.network.split('/')[0];
}
// Destination rules can cover any aligned prefix, including the default
// route. Keep the stricter delegation and WAN address checks separate.
function destination(value) {
  if (typeof value!=='string'||!/^([0-9a-f:]+)(?:\/(?:0|[1-9]\d{0,2}))?$/i.test(value)) return false;
  const [ip,len='128']=value.split('/');
  if (!isIPv6(ip)||Number(len)>128) return false;
  const address=new Address6(value);
  return address.startAddress().correctForm()===address.correctForm();
}
module.exports={empty,check,networks,files,active,matches,destination};
