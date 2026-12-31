'use strict';

const {isIPv4}=require('node:net');
const {Address4}=require('ip-address');
const {wanNamesOfRoutingConfig}=require('../util/wan_names');
const {pingPassed}=require('../sensors/wan_probe');
const takesOver=require('./failback');
const forwarding=require('./forwarding');
const masquerade=require('../plugins/nat/masquerade');

const nameOK=n=>typeof n==='string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(n) && !/^fwv\d+$/.test(n);
function candidates(plan,links,routes,subnets) {
  const defaults=routes.filter(r=>r.dst==='default');
  const active=defaults.filter(r=>r.dev===plan.wan);
  if (active.length!==1) return [];
  const primary=active[0];
  const networks=subnets.map(n=>new Address4(n));
  const addresses=i=>i?.addr_info?.filter(a=>a.family==='inet' && a.scope==='global')||[];
  const upstream=addresses(links.find(l=>l.ifname===plan.wan));
  if (upstream.length!==1) return [];
  networks.push(new Address4(upstream[0].local+'/'+upstream[0].prefixlen));
  return links.flatMap(l=>{
    const name=l.ifname, ips=addresses(l);
    if (!nameOK(name) || [plan.lan,plan.wan].includes(name) || !l.wired || l.master ||
        !l.flags.includes('LOWER_UP') || ips.length!==1 || !/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(l.address)) return [];
    const paths=defaults.filter(r=>r.dev===name);
    if (paths.length!==1 || !isIPv4(paths[0].gateway) || !(paths[0].metric>(primary.metric||0))) return [];
    const network=new Address4(ips[0].local+'/'+ips[0].prefixlen);
    if (networks.some(n=>network.isInSubnet(n)||n.isInSubnet(network))) return [];
    return [{name,mac:l.address,gateway:paths[0].gateway,metric:paths[0].metric}];
  });
}

// FireRouter primary_standby with automatic backupFailback. Hold the last
// selection through brief probe losses. Never switch to an untested backup.
function select(config,prior,primaryOK,backupOK) {
  const [primary,backup]=wanNamesOfRoutingConfig(config).filter(Boolean);
  const failures=primaryOK?0:Math.min(3,(prior.failures||0)+1);
  const successes=primaryOK?Math.min(3,(prior.successes||0)+1):0;
  const standby=prior.active===backup;
  const restored=successes>=3 && takesOver(config,{backup:false,seq:0},{backup:true,seq:1});
  const useBackup=backupOK && (standby ? !restored : failures>=3);
  return {active:useBackup?backup:primary,failures,successes,primaryOK,backupOK};
}
function passed(samples) {
  return pingPassed(samples.filter(Boolean).length,samples.length);
}
function extra(lans,wan) {
  const filter=[],nat=[];
  for (const {lan,network} of lans) {
    filter.push(...forwarding({lan,network,wan}).slice(0,-1).map(a=>['FIREWALLA_FWD',...a]));
    nat.push(masquerade(network,wan,'firewalla-standby'));
  }
  return {filter,nat};
}
// Mirror the primary host firewall's WAN DHCP and anti-spoof checks.
// No listener or SSH exception is copied onto the standby.
function host(network,wan) {
  const {Rule}=require('../../net2/Iptables');
  const rule=()=>new Rule().chn('FIREWALLA_IN').iif(wan);
  return [rule().pro('udp').mdl('udp','--sport 67 --dport 68').jmp('RETURN'),
    rule().src(network).jmp('DROP')].map(r=>r.essential().split(' '));
}
module.exports={nameOK,candidates,select,passed,extra,host};
