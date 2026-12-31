'use strict';

// A zero endpoint means the confirmed, untagged LAN. Never accept interface
// names, CIDRs or iptables expressions from dashboard requests.
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {Rule}=require('../net2/Iptables');
const {plan}=require('../firerouter/core/vlan_lan');
const file='/etc/firewalla/vlans.json';
const read=path=>JSON.parse(fs.readFileSync(path,'utf8'));
const ready=id=>fs.existsSync('/run/firewalla-network/vlan-'+id+'.ready');

function validate(state) {
  const ids=new Set([0,...state.items.filter(v=>v.enabled && v.ipv4).map(v=>v.vid)]);
  if (!Array.isArray(state.access) || state.access.length>64) throw Error('Invalid access list');
  const seen=new Set();
  for (const rule of state.access) {
    const {from,to,protocol,port}=rule;
    const ports=['tcp','udp'].includes(protocol);
    const key=[from,to,protocol,port].join('/');
    if (Object.keys(rule).length!==4 || !ids.has(from) || !ids.has(to) || from===to ||
        !['tcp','udp','icmp','all'].includes(protocol) ||
        (ports ? !Number.isInteger(port) || port<1 || port>65535 : port!==null) ||
        seen.has(key)) throw Error('Invalid or duplicate access rule');
    seen.add(key);
  }
  for (const {from,to,protocol} of state.access)
    if (protocol!=='all' && seen.has(from+'/'+to+'/all/')) throw Error('Overlapping access rules');
}

// Match control/Block.js outbound semantics. Only the original direction
// may initiate traffic. Scope replies to the same pair and service.
function rules(state,main,online=()=>true) {
  if (!state.access?.length) return [];
  const networks=new Map([[0,main]]);
  for (const v of state.items) if (v.enabled && v.ipv4 && online(v.vid))
    networks.set(v.vid,plan(v,'uplink'));
  return accessRules(networks,state.access);
}

function accessRules(networks,access,ipv6=false) {
  const rows=[];
  for (const {from,to,protocol,port} of access||[]) {
    if (!networks.has(from) || !networks.has(to)) continue;
    for (const reply of [false,true]) {
      const src=networks.get(reply?to:from),dst=networks.get(reply?from:to);
      const rule=new Rule().fam(ipv6?6:4).chn(ipv6?'FW6_ROUTE':'FIREWALLA_FWD').iif(src.lan).oif(dst.lan).src(src.network).dst(dst.network);
      if (protocol!=='all') rule.pro(ipv6&&protocol==='icmp'?'ipv6-icmp':protocol);
      if (port) rule[reply?'sport':'dport'](String(port));
      if (protocol==='icmp'&&ipv6) rule.mdl('icmp6','--icmpv6-type '+(reply?'129':'128'));
      else if (protocol==='icmp') rule.mdl('icmp','--icmp-type '+(reply?'0':'8'));
      rule.mdl('conntrack',reply?'--ctstate ESTABLISHED --ctdir REPLY':'--ctstate NEW,ESTABLISHED --ctdir ORIGINAL');
      if (!reply) rows.push(rule.jmp(ipv6?'FW6_POLICY':'FIREWALLA_POLICY').essential().split(' '));
      rows.push(rule.jmp('ACCEPT').essential().split(' '));
    }
  }
  return rows;
}

// Called under the same lock as dashboard edits. The second endpoint to
// start installs the pair and the first endpoint to stop removes it.
function incident(id) {
  if (!fs.existsSync(file)) return [];
  const state=read(file);
  if (!state.access?.length) return [];
  const main=require('../firerouter/core/ubuntu').render(read('/etc/firewalla/network.json'));
  require('./vlans').check(state,main.lan);
  return rules({...state,access:state.access.filter(r=>r.from===id || r.to===id)},main,n=>n===id || ready(n));
}

function edit(before,after,main,persist,online=ready,routing=require('./routed-lan')) {
  const adding=after.access.length>(before.access?.length||0);
  const entry=adding?after.access.at(-1):before.access.find(r=>!after.access.includes(r));
  const filter=rules({...before,access:[entry]},main,online);
  if (adding && !filter.length) throw Error('Both LANs must be online');
  if (filter.length) {
    if (adding) routing.guards();
    routing.filter({filter},adding);
  }
  try { persist(after); }
  catch (err) {
    if (filter.length) routing.filter({filter},!adding);
    throw err;
  }
}

function locked(script,args,input) {
  return execFileSync('/usr/bin/flock',['-w','5','/run/firewalla-network/segments.lock',
    process.execPath,'--no-addons',script,...args,'locked'],{input,encoding:'utf8',timeout:20000});
}
module.exports={accessRules,validate,rules,incident,edit,locked};
