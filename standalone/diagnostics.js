'use strict';

const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {isIPv4,isIPv6}=require('node:net');
const {Address4,Address6}=require('ip-address');
const {portInRange}=require('../alarm/PolicyMatch');
const {validMac,orderedManual}=require('./policies');
const rules=require('./custom-rules');
const intel=require('./protect');
const ids=require('./intrusion');

function valid(q) {
  if (!q) return false;
  const six=isIPv6(q.ip)&&/^[a-f0-9:]+$/i.test(q.ip);
  const extra=Object.hasOwn(q,'network')?1:0;
  if (extra&&!rules.isNetwork(q.network)) return false;
  if (q.mac==='firewall') return Object.keys(q).length===2+extra && six;
  return Object.keys(q).length===4+extra && validMac(q.mac) && q.mac===q.mac.toUpperCase() &&
    (isIPv4(q.ip)||six) && ['tcp','udp'].includes(q.protocol) && Number.isInteger(q.port) && q.port>0 && q.port<=65535;
}

// Simulate an outbound connection or a firewall-wide IPv6 source check. No lookup, packet transmission or policy writes.
function trace(q,state,manual,now=Date.now()) {
  if (!valid(q)) throw Error('Invalid connection');
  const {mac,ip,protocol,port}=q;
  const six=isIPv6(ip),address=six?new Address6(ip):new Address4(ip);
  const matches=[],notes=[];
  const add=(source,action,detail)=>matches.push({source,action,detail});
  const target=t=>!t || (six===t.includes(':') &&
    address.isInSubnet(six?new Address6(t):new Address4(t)));
  const service=(proto,range)=>(!proto || proto==='any' || proto===protocol) &&
    (!range || portInRange(String(range),port));
  const auto=state.auto;
  const scope=q.network||'intf:0';
  const network=state.ruleContext?.networks?.[scope];
  if (q.network&&!network) throw Error('Unknown network');
  if (state.ruleContext) {
    state={...state,custom:rules.effective(state.custom,state.ruleContext)};
    if (network) notes.push(network.label+' · Device → group → network → firewall. Allow wins at equal scope.');
  }
  let country;
  if (six) {
    if (!state.geoData?.digest6) throw Error('IPv6 GeoIP pending policy refresh');
    country=rules.geo.country(ip,state.geoData.digest6);
    notes.push('IPv6 · '+(rules.geo.catalog.countries[country]||'No mapped country')+' · DB-IP '+state.geoData.release6);
    if (mac==='firewall') {
      notes.push('New WAN IPv6 source against Geo-Blocking only. Other firewall checks still apply.');
      for (const r of rules.orderedRules(state.custom,state.groups,validMac)) {
        if (!rules.geo.managed(r)||!r.members.includes(null)||rules.direction(r)==='outbound'||(r.lan&&(!q.network||r.lan!==network.lan))) continue;
        if ((r.type==='country'?country:rules.geo.catalog.membership[country])===r.target)
          add('Rule #'+r.uid+' · '+(r.lan?network.label:'Firewall'),'block',r.target+' · Inbound');
      }
      return {decision:matches.length?'block':'pass',matches,notes,appliedAt:state.appliedAt,revision:state.custom.revision};
    }
    notes.push('Simulates routed IPv6 only. IPv4 address exceptions do not apply.');
    if (require('./ipv6').restricted(state).some(line=>
        line.includes(' '+mac+' ')||line==='-A FW6_POLICY -j DROP'||(network&&line==='-A FW6_POLICY -i '+network.lan+' -j DROP')))
      add('IPv6 forwarding guard','block','Waiting for IPv6 DNS data for a blocked domain or application');
  }
  if (state.quarantined?.includes(mac)) add('Quarantine','block','Device isolated');
  else if (auto?.enabled?!auto.approved.includes(mac):auto?.pending.includes(mac))
    add('Automatic quarantine','block','Approval required');
  if (state.blocked?.includes(mac)) add('Device pause','block','Internet access paused');
  if (state.scheduled?.[mac]) add('Scheduled or shared policy','block',String(state.scheduled[mac]));
  for (const p of orderedManual(manual)) {
    if (p.scope && !p.scope.some(m=>m.toUpperCase()===mac)) continue;
    if ((p.type==='mac'||target(p.target)) && service(p.protocol,p.remotePort))
      add('Administrator #'+p.number,p.action,p.target+' · priority '+p.seq);
  }
  if (protocol==='tcp') for (const r of ids.active(state.containment||[],now)) {
    if (r.mac===mac && (r.host ? r.host===ip : r.port===port))
      add('Intrusion prevention','block','Until '+new Date(r.until).toISOString());
  }
  if (intel.destinations(intel.effective(state.protect||intel.empty,state.ipsum),state.threatMaps||{}).includes(ip))
    add('Active Protect','block',ip);
  const groups=state.groups||{items:[]},cache=state.addresses||{};
  for (const r of rules.orderedRules(state.custom||rules.empty,groups,validMac)) {
    if (rules.direction(r)==='inbound'||(r.lan&&r.lan!==network?.lan)) continue;
    if ((!r.members.includes(null) && !r.members.includes(mac)) || !service(r.protocol,r.port)) continue;
    const group=r.tag && groups.items.find(g=>'tag:'+g.uid===r.tag[0]);
    const source='Rule #'+r.uid+' · '+(r.lan?network.label:group?group.name:r.members.includes(null)?'Firewall':'Device');
    if (rules.geo.managed(r)) {
      if (country===undefined) country=rules.geo.country(ip,state.geoVersion);
      if ((r.type==='country'?country:rules.geo.catalog.membership[country])!==r.target) continue;
    } else {
      if (r.type==='ip' && six!==r.target.includes(':')) continue;
      const targets=rules.destinations(r,cache,six);
      if (!targets.length) {
        notes.push(source+' · No active address for '+r.target);
        continue;
      }
      if (!targets.some(target)) continue;
    }
    add(source,r.isBlockAction()?'block':'allow',[r.target,r.protocol,r.port].filter(Boolean).join(' '));
  }
  return {decision:matches[0]?.action||'pass',matches,notes,appliedAt:state.appliedAt,revision:state.custom?.revision||0};
}

function read(query,config='/etc/firewalla/',runtime='/run/firewalla-network/') {
  if (!valid(query)) throw Error('Invalid connection');
  const state=JSON.parse(fs.readFileSync(runtime+'policies.json','utf8'));
  const file=config+'policies.json';
  const manual=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[];
  const digest=createHash('sha256').update(JSON.stringify(manual)).digest('hex');
  if (digest!==state.digest) return {mismatch:true};
  const result=trace(query,state,manual);
  if (isIPv6(query.ip)&&!fs.existsSync(runtime+'ipv6.json'))
    result.notes.unshift('IPv6 routing is inactive. This is a policy preview.');
  return result;
}
module.exports={valid,trace,read};
