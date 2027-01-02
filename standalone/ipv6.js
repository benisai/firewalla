'use strict';

const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {Rule}=require('../net2/Iptables');
const core=require('../firerouter/core/ipv6');
const {render}=require('../firerouter/core/ubuntu');
const segments=require('./segments');
const family=require('./family');
const {transaction}=require('./dns-policy');
const {save}=require('./addressing');
const dir='/run/firewalla-network/',config='/etc/firewalla/ipv6.json';
const boot=dir+'ipv6-boot.json',live=dir+'ipv6.json',owned=dir+'ipv6-files.json';
const read=(path,def)=>fs.existsSync(path)?JSON.parse(fs.readFileSync(path,'utf8')):def;
const write=(path,state)=>save(path,JSON.stringify(state));
const run=(cmd,...args)=>execFileSync(cmd,args,{encoding:'utf8',timeout:8000,maxBuffer:8388608}).trim();
const ip=(...args)=>JSON.parse(run('/usr/sbin/ip','-j','-6',...args));
const ipt=(...args)=>run('/usr/sbin/ip6tables','-w','5',...args);
const profile=()=>render(read('/etc/firewalla/network.json'));
const vlans=()=>read('/etc/firewalla/vlans.json',{items:[],access:[]});
const tagged=v=>v.items.filter(x=>x.enabled&&x.ipv4).map(x=>x.vid);
const layout=s=>s.mode==='off'?'off':JSON.stringify([s.mode,s.dns,s.wanAddress,s.wanGateway,s.prefix,s.hint,s.vlans]);
const chains=['FW6_HOST','FW6_ROUTE','FW6_POLICY','FW6_FAMILY'];
const hooks=['FIREWALLA6_IN -j FW6_HOST','FIREWALLA6_FWD -j FW6_ROUTE'];

function cleanup() {
  for (const path of read(owned,[])) fs.rmSync(path,{force:true});
  for (const path of [owned,boot]) fs.rmSync(path,{force:true});
}
function prepare() {
  const s=read(config,core.empty);
  if (s.mode==='off'||fs.existsSync('/etc/firewalla/safeguard-checkpoint')) return;
  core.check(s,tagged(vlans()));
  const paths=[];
  try {
    for (const [name,body] of Object.entries(core.files(profile(),s))) {
      const path='/run/systemd/network/'+name;
      fs.mkdirSync(require('node:path').dirname(path),{recursive:true});
      fs.writeFileSync(path,body,{flag:'wx',mode:0o644});
      paths.push(path);
      write(owned,paths);
    }
    write(boot,s);
  } catch(err) {
    for (const path of paths) fs.rmSync(path,{force:true});
    cleanup();
    throw err;
  }
}

// Keep manual MAC/service controls from the original policy chain. Rebuild
// tagged custom rules from the same snapshot in priority order: an AAAA-only
// rule has no IPv4 line to mirror and must still precede broader exceptions.
function policies(input,status={}) {
  const custom=require('./custom-rules'),digest=status.geoData?.digest6;
  const names=new Set();
  if (digest) for (const r of status.custom.items) {
    if (custom.geo.managed(r)&&!r.disabled&&r.direction!=='inbound')
      names.add(custom.geo.setName(r,status.geoVersion));
  }
  const lines=[];
  for (const line of input.split('\n')) {
    if (!line.startsWith('-A FIREWALLA_POLICY ')||/ -(?:s |d )/.test(line)||!/ -j (DROP|RETURN)$/.test(line)) continue;
    if (line.includes(' -m set ')) {
      const name=line.match(/--match-set (fw_geo_\w+) dst /)?.[1];
      if (digest&&name&&!names.has(name)) throw Error('Unexpected geographic policy set');
      continue;
    }
    if (digest&&/--comment "?ow_[a-f0-9]{16}/.test(line)) continue;
    lines.push(line.replace('FIREWALLA_POLICY','FW6_POLICY')
      .replace(/--comment "?ow_([a-f0-9]{16})(?:_[a-f0-9]{12})?"? /,'--comment ow_$1 '));
  }
  if (!digest) return lines;
  return lines.concat(custom.expand(status.custom,status.groups,status.addresses||{},
    require('./policies').validMac,true,digest,true));
}
// Inbound traffic carries the upstream MAC. IPv4 reservations cannot
// identify SLAAC clients. Network rules match the routed output interface.
function incoming(wan,status) {
  const digest=status.geoData?.digest6;
  if (!digest) return [];
  const custom=require('./custom-rules'),stats=require('./rule-stats');
  const items=status.custom.items.filter(r=>(r.scope==='firewall'||custom.isNetwork(r.scope))&&custom.geo.managed(r)&&custom.direction(r)!=='outbound');
  const rows=[];
  const ids=new Map(items.map(r=>[r.uid,stats.identity(r)]));
  for (const r of custom.orderedRules({items,networks:status.custom.networks},{items:[]},()=>false)) {
    const id=ids.get(r.uid);
    for (const chain of r.lan?['FW6_ROUTE']:['FW6_HOST','FW6_ROUTE']) {
      const rule=new Rule().fam(6).chn(chain).iif(wan).mdl('conntrack','--ctdir ORIGINAL --ctstate NEW')
        .set(custom.geo.setName(r,digest,true),'src').mdl('comment','--comment ow_'+id);
      if (r.lan) rule.oif(r.lan);
      rows.push('-A '+rule.jmp('DROP').essential());
    }
  }
  // Leave DHCPv6 and ICMPv6 control checks to the existing host guard.
  if (rows.some(line=>line.startsWith('-A FW6_HOST '))) rows.unshift('-A FW6_HOST -i '+wan+' -p udp --sport 547 --dport 546 -j RETURN',
    '-A FW6_HOST -i '+wan+' -p ipv6-icmp -j RETURN');
  return rows;
}
function restricted({geoData,addresses={},custom={items:[]},groups={items:[]}}) {
  const macs=new Set(),guards=new Set();
  for (const r of custom.items) {
    if (r.disabled||r.action!=='block'||['ip','port'].includes(r.type)) continue;
    // Preserve the old device guard until the first dual-stack policy commit.
    if ((geoData?.digest6||r.scope==='firewall'||r.direction==='inbound') && ['country','region'].includes(r.type)) continue;
    // Only guard a blocked name with neither a verified negative answer
    // nor usable saved AAAA data. Never widen an allow after DNS failure.
    if (geoData?.digest6 && !require('./apps').pending6(r,addresses)) continue;
    if (r.scope==='firewall') { guards.add('-A FW6_POLICY -j DROP'); continue; }
    if (require('./custom-rules').isNetwork(r.scope)) {
      const lan=custom.networks?.[r.scope]?.lan;
      if (lan && /^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(lan)) guards.add('-A FW6_POLICY -i '+lan+' -j DROP');
      continue;
    }
    const members=r.scope.startsWith('tag:')?groups.items.find(g=>'tag:'+g.uid===r.scope)?.members||[]:[r.scope];
    for (const mac of members) macs.add(mac);
  }
  require('./quarantine').validate([...macs],4096);
  return [...macs].map(mac=>'-A FW6_POLICY -m mac --mac-source '+mac+' -j DROP').concat([...guards]);
}
function firewall(plan,s,nets,access,policy,dns,upstream,status={}) {
  if (status.ruleContext) status={...status,custom:require('./custom-rules').effective(status.custom,status.ruleContext)};
  const lines=restricted(status).concat(policies(policy,status),incoming(plan.wan,status));
  const route=spec=>lines.push('-A FW6_ROUTE '+spec);
  const host=spec=>lines.push('-A FW6_HOST '+spec);
  const macs=new Set(family.types.flatMap(t=>Object.keys(dns[t]?.devices||{})));
  for (const mac of macs) {
    require('./quarantine').validate([mac]);
    lines.push('-A FW6_FAMILY -m mac --mac-source '+mac+' -j '+(family.profile(dns,mac)?'DROP':'RETURN'));
  }
  if (family.profile(dns,null)) lines.push('-A FW6_FAMILY -j DROP');
  route('-m conntrack --ctstate INVALID -j DROP');
  for (const range of ['::/128','::1/128','fe80::/10','ff00::/8']) {
    route('-s '+range+' -j DROP');
    route('-d '+range+' -j DROP');
  }
  for (const {lan,network,gateway} of nets.values()) {
    const rs='-i '+lan+' -p ipv6-icmp --icmpv6-type 133 -m hl --hl-eq 255';
    for (const source of ['fe80::/10','::/128']) host(rs+' -s '+source+' -j ACCEPT');
    host('-i '+lan+' -s '+network+' -d '+gateway+' -p ipv6-icmp --icmpv6-type 128 -m limit --limit 10/sec -j ACCEPT');
    if (s.dns) {
      for (const source of ['fe80::/10',network]) for (const proto of ['udp','tcp']) {
        const query='-i '+lan+' -s '+source+' -d fe80::/10 -p '+proto+' --dport 53';
        host(query+' -j FW6_FAMILY');
        host(query+' -j ACCEPT');
      }
    }
    route('-o '+plan.wan+' -d '+network+' -j DROP');
    route('-i '+plan.wan+' -s '+network+' -j DROP');
    route('-i '+lan+' ! -s '+network+' -j DROP');
    route('-i '+lan+' -s '+gateway+' -j DROP');
    route('-i '+lan+' -j FW6_POLICY');
    route('-i '+lan+' -j FW6_FAMILY');
    for (const proto of ['tcp','udp'])
      route('-i '+lan+' -p '+proto+' -m multiport --dports 53,853 -j DROP');
  }
  // Reuse the existing directional inter-LAN grants. No implicit lateral route.
  for (const row of segments.accessRules(nets,access,true))
    if (row.at(-1)!=='FW6_POLICY') lines.push('-A '+row.join(' '));
  if (upstream) {
    for (const r of s.rules) {
      const p=nets.get(r.vid);
      if (!core.matches(p,r.host)) continue;
      const inbound=r.direction==='in';
      const rule=new Rule().fam(6).chn('FW6_ROUTE').iif(inbound?plan.wan:p.lan).oif(inbound?p.lan:plan.wan);
      rule[inbound?'dst':'src'](r.host);
      if (r.remote) rule[inbound?'src':'dst'](r.remote);
      rule.pro(r.protocol).dport(String(r.port));
      if (inbound) rule.mdl('conntrack','--ctdir ORIGINAL --ctstate NEW,ESTABLISHED');
      lines.push('-A '+rule.jmp(inbound?'ACCEPT':'DROP').essential());
    }
    for (const {lan,network} of nets.values()) {
      const outbound='-i '+lan+' -o '+plan.wan+' -s '+network;
      const inbound='-i '+plan.wan+' -o '+lan+' -d '+network;
      route(inbound+' -m conntrack --ctdir REPLY --ctstate ESTABLISHED,RELATED -j ACCEPT');
      route(outbound+' -m conntrack --ctstate NEW,ESTABLISHED,RELATED -j ACCEPT');
    }
  }
  route('-j DROP');
  return {chains,hooks,lines};
}

function restore(input,execute=execFileSync) {
  for (const extra of [['--test'],[]]) execute('/usr/sbin/ip6tables-restore',['--wait','5','--noflush',...extra],
    {input,timeout:10000});
}
function guard() {
  for (const [base,chain] of [['INPUT','FIREWALLA6_IN'],['FORWARD','FIREWALLA6_FWD']]) {
    if (ipt('-S',base).split('\n')[1]!=='-A '+base+' -j '+chain||
        ipt('-S',chain).split('\n').at(-1)!=='-A '+chain+' -j DROP') throw Error('IPv6 guard missing');
  }
}
function snapshot(s,input,status) {
  const plan=profile(),v=vlans();
  core.check(s,tagged(v));
  const nets=core.active(plan,s,ip('address','show'),id=>fs.existsSync(dir+'vlan-'+id+'.ready'));
  const upstream=ip('route','show','default','dev',plan.wan).some(r=>!r.flags?.includes('linkdown'));
  const policy=input??run('/usr/sbin/iptables','-w','5','-S','FIREWALLA_POLICY');
  const dns=read('/etc/firewalla/adblock/devices.json',{});
  const spec=firewall(plan,s,nets,v.access,policy,dns,upstream,status??read(dir+'policies.json',{}));
  require('./vlan-vpn').ipv6(spec,nets);
  return {spec,upstream,networks:[...nets.values()]};
}
const forwarding='/proc/sys/net/ipv6/conf/all/forwarding';
function stop() {
  const state=read(live,null);
  if (!state) return;
  fs.writeFileSync(forwarding,'0');
  restore(transaction('filter',state.spec,'down'));
  fs.unlinkSync(live);
}
function sync(s=read(config,core.empty),input,status) {
  const started=read(boot,core.empty);
  if (s.mode==='off'||layout(s)!==layout(started)) return stop();
  guard();
  const old=read(live,null),next=snapshot(s,input,status);
  if (old) for (const hook of hooks) {
    if (ipt('-S',hook.split(' ')[0]).split('\n')[1]!=='-A '+hook) throw Error('Lost IPv6 hook');
  }
  if (!old&&fs.readFileSync(forwarding,'utf8').trim()!=='0') throw Error('IPv6 forwarding already managed');
  if (JSON.stringify(old)!==JSON.stringify(next)) {
    restore(transaction('filter',next.spec,old?'replace':'up'));
    try { write(live,next); }
    catch(err) { restore(transaction('filter',old?.spec||next.spec,old?'replace':'down')); throw err; }
  }
  if (fs.readFileSync(forwarding,'utf8').trim()!=='1') fs.writeFileSync(forwarding,'1');
}
function referenced(id) {
  return [config,boot].some(path=>read(path,core.empty).vlans.some(v=>v.vid===id));
}
function change(s,input,available,networks) {
  if (!input||s.revision!==input.revision) throw Error('Refresh IPv6 settings');
  const next=core.check({...input,revision:s.revision+1},available);
  for (const rule of next.rules) if (!s.rules.some(r=>JSON.stringify(r)===JSON.stringify(rule))&&
      (s.mode==='off'||layout(next)!==layout(s)||!core.matches(networks.find(p=>p.vid===rule.vid),rule.host)))
    throw Error('Use a device address from an active IPv6 LAN');
  return next;
}
function handle(input) {
  require('./lan-web').profile();
  const s=read(config,core.empty),v=vlans(),state=read(live,{networks:[],upstream:false});
  if (input==='list') return {settings:s,available:v.items.filter(x=>x.enabled&&x.ipv4).map(({vid,name})=>({vid,name})),
    pending:layout(s)!==layout(read(boot,core.empty)),running:fs.existsSync(live),networks:state.networks,upstream:state.upstream};
  if (fs.existsSync('/etc/firewalla/safeguard-checkpoint')) throw Error('Network trial pending');
  let next;
  try { next=change(s,input,tagged(v),state.networks); }
  catch(err) { return {error:err.message}; }
  write(config,next);
  try { sync(next); }
  catch(err) { write(config,s); sync(s); throw err; }
  return handle('list');
}
function audit() {
  const state=read(live,null),s=read(config,core.empty);
  if (!state) {
    if (s.mode!=='off'||fs.readFileSync(forwarding,'utf8').trim()!=='0') throw Error('IPv6 inactive or pending restart');
    return false;
  }
  guard();
  run('/usr/bin/systemctl','is-active','--quiet','firewalla-ipv6.service');
  if (JSON.stringify(snapshot(s))!==JSON.stringify(state)||fs.readFileSync(forwarding,'utf8').trim()!=='1')
    throw Error('IPv6 state drift');
  for (const chain of chains) {
    const lines=state.spec.lines.filter(l=>l.startsWith('-A '+chain+' '));
    const actual=ipt('-S',chain).split('\n').slice(1);
    if (chain==='FW6_ROUTE' && actual.at(-2)?.includes(' -j LOG ')) require('./blocked').verifySampler(chain,actual,ipt);
    if (actual.length!==lines.length) throw Error('Unexpected IPv6 chain length');
    for (const [index,line] of lines.entries()) {
      if (line.split(' -j ')[1]!==actual[index].split(' -j ')[1]) throw Error('Unexpected IPv6 target order');
      ipt('-C',...line.slice(3).split(' '));
    }
  }
  return true;
}
function selftest() {
  if (fs.readlinkSync('/proc/self/ns/net')===fs.readlinkSync('/proc/1/ns/net'))
    throw Error('Isolated network namespace required');
  const plan={wan:'testwan',lan:'testlan'};
  const s={...core.empty,mode:'static',dns:true,prefix:'2001:db8::/56',vlans:[{vid:20,slot:1}],
    rules:[{direction:'in',vid:0,protocol:'tcp',port:443,host:'2001:db8::2',remote:'2001:db8:ffff::/64'}]};
  core.check(s,[20]);
  const nets=core.active(plan,s,[{ifname:plan.lan,addr_info:[{local:'2001:db8::1',prefixlen:64}]},
    {ifname:'fwv20',addr_info:[{local:'2001:db8:0:1::1',prefixlen:64}]}],()=>true);
  const spec=firewall(plan,s,nets,[{from:0,to:20,protocol:'icmp',port:null}],
    '-A FIREWALLA_POLICY -m mac --mac-source 02:00:00:00:00:01 -j DROP',{},true);
  if (nets.size!==2) throw Error('Missing IPv6 subnet');
  restore('*filter\n-N FIREWALLA6_IN\n-N FIREWALLA6_FWD\n-A FIREWALLA6_FWD -j DROP\nCOMMIT\n');
  for (const op of ['up','replace','down']) {
    restore(transaction('filter',spec,op));
    if (op==='up') for (const line of spec.lines) ipt('-C',...line.slice(3).split(' '));
  }
}
module.exports={restricted,selftest,handle,change,firewall,prepare,cleanup,referenced,sync,stop,audit,hooks,policies,restore};
if (require.main===module) {
  if (process.getuid()!==0||process.platform!=='linux') throw Error('Ubuntu root helper only');
  const action=process.argv[2];
  if (action==='watch') {
    const tick=()=>execFileSync('/usr/bin/flock',['-w','35','/run/firewalla-policy.lock',process.execPath,
      '--no-addons',__filename,'sync'],{timeout:60000,stdio:'inherit'});
    tick();
    setInterval(tick,5000);
  } else if (action==='sync') sync();
  else if (action==='stop') stop();
  else throw Error('Invalid IPv6 action');
}
