'use strict';

const {Rule}=require('../net2/Iptables');
const {servers}=require('../extension/dnscrypt/defaultServers.json');
const {DNSCryptConfig}=require('../extension/dnscrypt/config');
const {endpoint}=require('./doh');

const chain='FW_FAMILY_BYPASS';
const feed='https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/doh-vpn-proxy-bypass-onlydomains.txt';
const probe='bypass-check.invalid';
// Keep a local baseline for offline starts and failed feed updates.
const baseline=[probe,'use-application-dns.net','resolver.arpa','mask.icloud.com','mask-h2.icloud.com',
  'dns.google','dns.cloudflare.com','cloudflare-dns.com','one.one.one.one','quad9.net',
  'dns.nextdns.io','dns.adguard-dns.com','doh.opendns.com','warp.cloudflare.com',
  'cloudflareclient.com','nordvpn.com','protonvpn.com','mullvad.net','expressvpn.com'];
function domains(text) {
  if (text===undefined) return new Set(baseline);
  // The discovery name is deliberately reserved. Validate everything else
  // with the existing feed parser without relaxing other .arpa restrictions.
  const names=require('./adblock').domains(text.replace(/^resolver\.arpa\r?$/m,probe),true);
  return new Set([...baseline,...names]);
}
function rules(rows) {
  if (!rows.some(row=>row[2])) return [];
  const lines=[];
  // Forwarding only. The router's own DoH traffic never enters this chain.
  // Exempt MACs need an explicit return only under a protected default.
  if (!rows.at(-1)[2]) rows=rows.filter(row=>row[2]);
  for (const [mac,,mask] of rows) {
    const match=mac?' -m mac --mac-source '+mac:'';
    lines.push('-A FW_DNS_FORWARD'+match+(mask?' -g '+chain:' -j RETURN'));
  }
  const drop=()=>new Rule().chn(chain).jmp('DROP');
  const add=rule=>lines.push('-A '+rule.essential());
  const ips=new Set(new DNSCryptConfig(console).filterUsableServers(servers).map(endpoint));
  for (const ip of ['1.1.1.1','8.8.4.4','149.112.112.112','1.1.1.2','1.0.0.2','1.1.1.3','1.0.0.3',
    '94.140.14.14','94.140.15.15','208.67.222.222','208.67.220.220','45.90.28.0/24','45.90.30.0/24']) ips.add(ip);
  for (const ip of ips) for (const proto of ['tcp','udp'])
    add(drop().pro(proto).dst(ip).mdl('multiport','--dports 443,8443'));
  // OpenVPN, PPTP, IKE/IPsec, L2TP, WireGuard and WARP defaults.
  add(drop().pro('tcp').mdl('multiport','--dports 1194,1723'));
  add(drop().pro('udp').mdl('multiport','--dports 500,1194,1701,2408,4500,51820'));
  for (const proto of ['47','50','51']) add(drop().pro(proto));
  return lines;
}
module.exports={chain,feed,probe,domains,rules};
