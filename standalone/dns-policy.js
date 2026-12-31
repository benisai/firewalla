'use strict';

const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {Rule,getDNSRedirectChain} = require('../net2/Iptables');
const {deviceState,deviceAction,publish} = require('../sensor/adblockCore');
const {validate} = require('./quarantine');
const path = '/etc/firewalla/adblock/devices.json';
const runtime = '/run/firewalla-dns-policy';
const port = 1053;
const family=require('./family');
const bypass=require('./bypass');
const {setDevice}=require('../sensor/familyCore');
const familyChain='FW_DNS_FAMILY';
const redirect = getDNSRedirectChain('local');
const plain = 'FW_DNS_PLAIN', forward = 'FW_DNS_FORWARD';
const defaults = {default:true,protect:true,encrypted:false,devices:{}};
const protocols = ['udp','tcp'];

function check(s) {
  if (!s || !['default','protect','encrypted'].every(k=>typeof s[k]==='boolean') ||
      !s.devices || Object.getPrototypeOf(s.devices)!==Object.prototype ||
      Object.values(s.devices).some(v=>v!==1 && v!==-1)) throw Error('Invalid DNS policy');
  validate(Object.keys(s.devices));
  for (const type of family.types) {
    const policy=s[type];
    if (policy===undefined) continue;
    if (typeof policy?.default!=='boolean' || !policy.devices || Object.getPrototypeOf(policy.devices)!==Object.prototype ||
        Object.values(policy.devices).some(v=>v!==1 && v!==-1)) throw Error('Invalid family policy');
    validate(Object.keys(policy.devices));
  }
  return s;
}

function edit(old,[action,arg,value,...extra]) {
  const next = structuredClone(check(old));
  if (extra.length) throw Error('Unexpected arguments');
  if (family.types.includes(action)) {
    const policy=next[action] ??= {default:false,devices:{}};
    if (arg==='default' && ['on','off'].includes(value)) policy.default=value==='on';
    else {
      if (typeof arg!=='string' || !['inherit','on','off'].includes(value)) throw Error('Invalid family action');
      const mac=arg.toUpperCase();
      validate([mac]);
      setDevice(policy.devices,mac,{on:true,off:null,inherit:false}[value]);
      if (!policy.devices[mac]) delete policy.devices[mac];
    }
  } else if (action==='device' && ['on','off','inherit'].includes(value)) {
    const mac = arg.toUpperCase();
    validate([mac]);
    const state = deviceState({on:true,off:null,inherit:false}[value]);
    if (state) next.devices[mac] = state;
    else delete next.devices[mac];
  } else if (['default','protect','encrypted'].includes(action) &&
             ['on','off'].includes(arg) && value===undefined) next[action] = arg==='on';
  else throw Error('Expected device MAC on|off|inherit, or default|protect|encrypted on|off');
  return check(next);
}

// Keep the DHCP resolver as the filtered path. Only the DNS-only listener
// receives exceptions. Its configuration cannot contain leases or filters.
function resolver({gateway,dnsmasq},managed=false) {
  const upstream = dnsmasq.split('\n').filter(line=>line.startsWith('server='));
  if (!upstream.length) throw Error('Missing upstream DNS');
  return ['port='+port,'listen-address='+gateway,'bind-interfaces','no-hosts','no-resolv',
    'domain-needed','bogus-priv','strict-order','cache-size=1000','pid-file=',...(managed?['servers-file=/etc/firewalla/adblock/upstream']:upstream),''].join('\n');
}

function rules({lan,network,gateway,nativeCapable,familyCapable,bypassCapable},settings,native=false) {
  const {devices,protect,encrypted} = check(settings);
  const filter = [], nat = [];
  const overrides=new Set([...Object.keys(devices),...family.types.flatMap(t=>Object.keys(settings[t]?.devices||{}))]);
  const selection=mac=>[mac,devices[mac] ?? (settings.default?1:-1),family.profile(settings,mac)];
  const fallback=selection(null);
  const rows=[...overrides].map(selection).filter(([,state,mask])=>state!==fallback[1] || mask!==fallback[2]);
  rows.push(fallback);
  for (const proto of protocols) {
    const inbound = ()=>new Rule().chn(plain).pro(proto).mdl('conntrack',
      '--ctstate DNAT --ctproto '+proto+' --ctorigdstport 53');
    // Recheck the MAC even for cached DNAT connections after an override changes.
    for (const dest of [protect && 53,encrypted && 853].filter(Boolean))
      filter.push('-A '+new Rule().chn(forward).pro(proto).dport(dest).jmp('DROP').essential());
    for (const [mac,state,mask] of rows) {
      const filtered = deviceAction(state)==='on';
      const match = r=>mac ? r.mdl('mac','--mac-source '+mac) : r;
      // Family clients retain their dedicated target even if the native proxy
      // stops. Never silently send a protected client to unfiltered DNS.
      const targetPort=mask?family.port(mask,filtered):filtered?(native?1054:53):port;
      const target=gateway+':'+targetPort;
      if (familyCapable) {
        const matchMac=mac?' -m mac --mac-source '+mac:'';
        const gate='-A '+familyChain+' -p '+proto+matchMac;
        if (mask) filter.push(gate+' --dport '+targetPort+' -j RETURN');
        filter.push(gate+' -j '+(mask?'DROP':'RETURN'));
        filter.push('-A '+forward+' -p '+proto+matchMac+' -m multiport --dports 53,853 -j '+(mask?'DROP':'RETURN'));
      }
      const rule = match(new Rule('nat').chn(redirect).pro(proto).dport(53));
      if (!protect && !mask) rule.dst(gateway);
      nat.push('-A '+rule.dnat(target).essential());
      if (!protect && !mask && mac && fallback[2])
        nat.push('-A '+redirect+' -p '+proto+' --dport 53 -m mac --mac-source '+mac+' -j RETURN');
      filter.push('-A '+match(inbound())
        .jmp(filtered || mask ? 'DROP' : 'RETURN').essential());
    }
  }
  if (bypassCapable) filter.push(...bypass.rules(rows));
  filter.push('-A '+plain+' -j DROP');
  // Goto returns past FIREWALLA_IN only for authorized redirected queries.
  const scope = '-i '+lan+' -s '+network;
  return {
    filter:{chains:familyCapable?[plain,forward,familyChain,...(bypassCapable?[bypass.chain]:[])]:[plain,forward],hooks:[
      ...protocols.map(p=>'FIREWALLA_IN '+scope+' -d '+gateway+' -p '+p+' --dport '+port+' -g '+plain),
      ...(nativeCapable ? protocols.map(p=>'FIREWALLA_IN '+scope+' -d '+gateway+' -p '+p+
        ' --dport 1054 -m conntrack --ctstate DNAT --ctproto '+p+' --ctorigdstport 53 -j RETURN') : []),
      ...(familyCapable ? protocols.flatMap(p=>[
        'FIREWALLA_IN '+scope+' -d '+gateway+' -p '+p+' --dport 1055:1060 -m conntrack --ctstate DNAT --ctproto '+p+' --ctorigdstport 53 -j RETURN',
        'FIREWALLA_IN '+scope+' -d '+gateway+' -p '+p+' -m multiport --dports 53,1054:1060 -j '+familyChain]) : []),
      'FIREWALLA_FWD '+scope+' -j '+forward],lines:filter},
    nat:{chains:[redirect],hooks:protocols.map(p=>
      'PREROUTING '+scope+' -p '+p+' --dport 53 -j '+redirect),lines:nat}
  };
}

function transaction(table,{chains,hooks,lines},op) {
  const text=['*'+table];
  if (op==='up') text.push(...chains.map(c=>'-N '+c),...hooks.map(h=>'-I '+h));
  else if (op==='down') text.push(...hooks.map(h=>'-D '+h));
  if (op!=='up') text.push(...chains.map(c=>'-F '+c));
  if (op==='down') text.push(...chains.map(c=>'-X '+c));
  else text.push(...lines);
  return [...text,'COMMIT',''].join('\n');
}

function restore(input,test) {
  execFileSync('/usr/sbin/iptables-restore',['--wait','5','--noflush',...(test?['--test']:[])],
    {input,timeout:15000,stdio:['pipe','pipe','pipe']});
}

// Each table commits atomically. Validate both first, then undo the first
// commit if the second fails. Never flush a router or administrator chain.
function install(plan,next,old,run=restore,native=false) {
  applyTables(next,old,state=>rules(plan,state,native),run);
}

function applyTables(next,old,render,run=restore) {
  const op = !old ? 'up' : !next ? 'down' : 'replace';
  const specs = render(next || old);
  const [first,last] = op==='down' ? ['nat','filter'] : ['filter','nat'];
  const input = key=>transaction(key,specs[key],op);
  run(input(first),true);
  run(input(last),true);
  run(input(first),false);
  try { run(input(last),false); }
  catch (err) {
    run(transaction(first,render(old || next)[first],!old?'down':!next?'up':'replace'),false);
    throw err;
  }
}

async function change(plan,old,args,save,commit=install) {
  const next = edit(old,args);
  commit(plan,next,old);
  try { await save(next); }
  catch (err) { commit(plan,old,next); throw err; }
  return next;
}

module.exports={applyTables,defaults,edit,check,rules,transaction,install,change,resolver};

const read = file=>JSON.parse(fs.readFileSync(file,'utf8'));
const run = (cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',timeout:10000}).trim();

function selftest() {
  if (fs.readlinkSync('/proc/self/ns/net')===fs.readlinkSync('/proc/1/ns/net'))
    throw Error('Expected an isolated network namespace');
  const plan = require('../firerouter/core/ubuntu').render(require('../firerouter/network/ubuntu.example.json'));
  const next=edit({...defaults,encrypted:true},['family','02:00:00:00:00:01','on']);
  restore('*filter\n:FIREWALLA_IN - [0:0]\n:FIREWALLA_FWD - [0:0]\nCOMMIT\n',false);
  plan.nativeCapable=plan.bypassCapable=plan.familyCapable=true;
  install(plan,next,null);
  install(plan,next,next,restore,true);
  install(plan,defaults,next);
  install(plan,null,defaults);
  execFileSync('dnsmasq',['--test','--conf-file=-'],{input:resolver(plan),stdio:['pipe','pipe','pipe']});
}

async function main(args) {
  if (process.platform!=='linux' || process.getuid()!==0) throw Error('Ubuntu root helper only');
  const [action] = args;
  if (action==='selftest') return selftest();
  const owner = runtime+'/owner.json';
  const marker=runtime+'/native';
  if (action==='native-on' || action==='native-off') {
    const on=action==='native-on';
    if (fs.existsSync(marker)===on) return;
    const plan=read(owner);
    if (!plan.nativeCapable) throw Error('Restart DNS policy first');
    const settings=fs.existsSync(path) ? check(read(path)) : defaults;
    const route=enabled=>restore(transaction('nat',rules(plan,settings,enabled).nat,'replace'),false);
    if (on) fs.writeFileSync(marker,'active\n',{flag:'wx'});
    try { route(on); }
    catch (err) { if (on) fs.unlinkSync(marker); throw err; }
    if (!on) fs.unlinkSync(marker);
    return;
  }
  if (action==='down') {
    if (fs.existsSync(owner)) {
      install(read(owner),null,defaults);
      fs.rmSync(marker,{force:true});
      fs.unlinkSync(owner);
    }
    return;
  }
  if (action==='probe') {
    const {gateway} = read(owner);
    for (const p of [53,port]) {
      const result = run('dig',['-r','+time=1','+tries=3','+comments','@'+gateway,'-p',String(p),'localhost.','A']);
      if (!/status: (NXDOMAIN|NOERROR|REFUSED),/.test(result)) throw Error('DNS unavailable on port '+p);
    }
    return;
  }
  const old = fs.existsSync(path) ? check(read(path)) : defaults;
  if (action==='family-refresh') {
    if (fs.existsSync(marker)) await family.ensure(old,read(owner).gateway);
    return;
  }
  if (action==='devices') {
    console.log(JSON.stringify({...old,devices:Object.fromEntries(Object.entries(old.devices)
      .map(([mac,state])=>[mac,deviceAction(state)])),active:fs.existsSync(owner)},null,2));
    return;
  }
  const plan = require('../firerouter/core/ubuntu').render(read('/etc/firewalla/network.json'));
  const {lan,network,gateway} = require('./lan-web').profile();
  if (plan.lan!==lan || plan.gateway!==gateway || plan.network!==network)
    throw Error('Router configuration changed');
  if (!require('./adblock').resolverPID()) throw Error('Reboot to attach the LAN DNS filter first');
  run('iptables',['-w','5','-C','INPUT','-j','FIREWALLA_IN']);
  run('iptables',['-w','5','-C','FORWARD','-j','FIREWALLA_FWD']);
  if (action==='up') {
    if (fs.existsSync(owner)) throw Error('DNS rules already installed');
    plan.bypassCapable=plan.familyCapable=true;
    for (const [table,{chains}] of Object.entries(rules(plan,old))) {
      const existing = run('iptables',['-w','5','-t',table,'-S']).split('\n');
      if (chains.some(c=>existing.includes('-N '+c))) throw Error('Reserved DNS chain already exists');
    }
    const managed=fs.existsSync('/etc/firewalla/adblock/upstream');
    let conf=resolver(plan,managed);
    if (fs.existsSync('/run/firewalla-network/local.hosts')) {
      const local=require('./local-dns');
      conf=managed?conf+local.directive+'\n':local.attach(conf,local.settings(),false);
    }
    fs.writeFileSync(runtime+'/plain.conf',conf,{mode:0o644});
    run('dnsmasq',['--test','--conf-file='+runtime+'/plain.conf']);
    plan.nativeCapable=plan.bypassCapable=plan.familyCapable=true;
    install(plan,old,null);
    try { fs.writeFileSync(owner,JSON.stringify({lan,network,gateway,nativeCapable:true,familyCapable:true,bypassCapable:true}),{mode:0o600,flag:'wx'}); }
    catch (err) { install(plan,null,old); throw err; }
    return;
  }
  run('systemctl',['is-active','--quiet','firewalla-dns-plain.service']);
  const active = read(owner);
  if (active.lan!==lan || active.network!==network || active.gateway!==gateway)
    throw Error('Restart DNS policy after changing the router configuration');
  plan.familyCapable=active.familyCapable;
  plan.bypassCapable=active.bypassCapable;
  if (family.types.includes(action)) {
    const proposed=edit(old,args);
    if (family.types.some(t=>family.needed(proposed[t])) && args[2]!=='off') {
      if (!active.familyCapable || !fs.existsSync(marker)) throw Error('Native DNS required');
      await family.ensure(proposed,gateway);
    }
  }
  const next = await change(plan,old,args,s=>publish(path,tmp=>
    fs.promises.writeFile(tmp,JSON.stringify(s)+'\n',{mode:0o600})),
    (p,n,o)=>install(p,n,o,restore,fs.existsSync(marker)));
  console.log('DNS policy saved. Device overrides:',Object.keys(next.devices).length);
}
if (require.main===module) main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
