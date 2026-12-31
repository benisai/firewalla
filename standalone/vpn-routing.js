'use strict';

// Match Monitorable.vpnClient: true uses the profile, null explicitly clears
// VPN routing and deleting the policy restores inheritance.
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {isIPv4}=require('node:net');
const {assignMembers}=require('./qos');
const {validate}=require('./quarantine');
const {exact,save}=require('./addressing');
const {classifier,validateTargets,nft}=require('./policy-routing');
const {render:router}=require('../firerouter/core/ubuntu');
const bit=require('./wireguard').bit;
if (!/^0x[0-9a-f]{1,8}$/i.test(bit)||!Number(bit)||(Number(bit)&(Number(bit)-1))!==0)
  throw Error('Expected a single VPN routing mark bit');
const base='/etc/firewalla/',runtime='/run/firewalla-network/';
const filename='vpn-routes.json',table='firewalla_vpn_routes';
const marker=runtime+'vpn-routes-owner',digest=runtime+'vpn-routes-digest';
const empty={revision:0,defaultVpn:true,strictVPN:false,rules:[]};
const read=(f,def)=>fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):def;
const group=s=>/^tag:[1-9]\d{0,15}$/.test(s);
const settings=(path=base)=>check(read(path+filename,empty));
const memberships=()=>read(base+'device-groups.json',{items:[]});
const plan=()=>router(read(base+'network.json'));
const hash=s=>createHash('sha256').update(s).digest('hex');

function check(s) {
  const legacy=exact(s,['revision','defaultVpn','rules']);
  if ((!legacy&&(!exact(s,['revision','defaultVpn','rules','strictVPN'])||typeof s.strictVPN!=='boolean'))||
      !Number.isSafeInteger(s.revision)||s.revision<0||
      typeof s.defaultVpn!=='boolean'||!Array.isArray(s.rules)||s.rules.length>64) throw Error('Invalid VPN routing profile');
  const used=new Set();
  for (const r of s.rules) {
    if (!exact(r,['scope','state'])||typeof r.scope!=='string'||used.has(r.scope)||
        (r.state!==true&&r.state!==null)) throw Error('Invalid VPN preference');
    if (!group(r.scope)) validate([r.scope]);
    used.add(r.scope);
  }
  return s;
}
function change(old,input,groups,known) {
  check(input);
  if ((old.strictVPN&&input.strictVPN===undefined)||old.revision!==input.revision) throw Error('Refresh VPN routing');
  validateTargets(old,input,groups,[],known);
  return check({...input,revision:old.revision+1});
}
function referenced(scope,path=base) {
  return settings(path).rules.some(r=>r.scope===scope);
}
function render(s,groups,{lan,network}) {
  check(s);
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(lan)||!isIPv4(network.split('/')[0])||
      !/^[0-9.]+\/([1-9]|[12]\d|30)$/.test(network)) throw Error('Invalid main LAN');
  if (s.rules.some(r=>group(r.scope)&&!groups.items.some(g=>'tag:'+g.uid===r.scope)))
    throw Error('Missing VPN group');
  // First resolve direct devices and group order, including explicit rules
  // equal to the default. Only exceptions need a kernel match.
  const exceptions=assignMembers(s.rules,groups).filter(r=>Boolean(r.state)!==s.defaultVpn)
    .flatMap(r=>r.members).sort();
  const classify=!s.defaultVpn||exceptions.length>0;
  if (!classify&&!s.strictVPN) return null;
  const family=s.strictVPN?'inet':'ip';
  const target=family+' '+table;
  const lines=['create table '+target];
  // Both clients mark original main-LAN packets at mangle priority -150.
  // Clear only their shared bit, before WAN policy classification at -90.
  const match=exceptions.length?'ether saddr '+(s.defaultVpn?'':'!= ')+'{ '+exceptions.join(', ')+' } ':'';
  const clear='0x'+(~Number(bit)>>>0).toString(16);
  if (classify) lines.push(
    'add chain '+target+' select_vpn { type filter hook prerouting priority -140; policy accept; }',
    'add rule '+target+' select_vpn iifname "'+lan+'" ip saddr '+network+' ct direction original meta mark & '+
      bit+' != 0 '+match+'meta mark set meta mark & '+clear);
  if (s.strictVPN) {
    // Like Firewalla's strictVPN hard set, protection must exist independently
    // of client state and route marks. Inspect the actual egress before any
    // established-connection accept. Returning still leaves policy checks intact.
    const clients=[require('./wireguard').client.dev,require('./openvpn').dev.client];
    const from='add rule '+target+' protect iifname "'+lan+'" ';
    const members='ether saddr { '+exceptions.join(', ')+' } ';
    lines.push('add chain '+target+' protect { type filter hook forward priority -10; policy accept; }',
      'add chain '+target+' require_vpn');
    if (s.defaultVpn) {
      if (exceptions.length) lines.push(from+members+'return');
      lines.push(from+'jump require_vpn');
    } else if (exceptions.length) lines.push(from+members+'jump require_vpn');
    lines.push('add rule '+target+' require_vpn meta nfproto ipv4 oifname { "'+clients.join('", "')+
      '" } meta mark & '+bit+' != 0 return',
      'add rule '+target+' require_vpn drop');
  }
  return lines.join('\n')+'\n';
}

function fingerprint(text) {
  const family=text.startsWith('create table inet ')?'inet':'ip';
  return hash(text+nft(['-n','-s','list','table',family,table]));
}
function install(text) {
  classifier(table,marker,nft,['ip','inet'])(text);
  if (text) save(digest,fingerprint(text));
  else fs.rmSync(digest,{force:true});
}
function sync(groups=memberships()) {
  const s=settings();
  if (!s.strictVPN&&!s.rules.length&&s.defaultVpn&&!fs.existsSync(marker)) return;
  install(render(s,groups,plan()));
}
// Call before forwarding is enabled, outside optional VPN startup recovery.
function prepare() {
  require('./wireguard').protectSite();
  if (!settings().strictVPN) return;
  try {audit();}
  catch {sync();audit();}
}
function cleanup() {
  // Keep the guard even if a tunnel goes away or network rollback fails.
  if (!settings().strictVPN) install(null);
}
function audit() {
  const text=render(settings(),memberships(),plan());
  if (Boolean(text)!==fs.existsSync(marker)||text&&(!fs.existsSync(digest)||fs.readFileSync(digest,'utf8')!==fingerprint(text)))
    throw Error('VPN routing policy missing or changed');
}
function commit(previous,next,groups,lan,persist,apply=install) {
  const old=render(previous,groups,lan),wanted=render(next,groups,lan);
  // Never relax a saved guard before the new policy is durable.
  if (previous.strictVPN) {
    persist(next);
    try {apply(wanted);}
    catch(err) {persist(previous);apply(old);throw err;}
  } else {
    try {apply(wanted);persist(next);}
    catch(err) {apply(old);throw err;}
  }
}
function handle(input) {
  require('./lan-web').profile();
  let state=settings();
  if (input!=='list') {
    if (fs.existsSync(base+'safeguard-checkpoint')) throw Error('Network trial pending');
    const groups=memberships();
    let next;
    try {next=change(state,input,groups);}
    catch {return {error:'Refresh and check VPN targets'};}
    commit(state,next,groups,plan(),s=>save(base+filename,JSON.stringify(s)));
    state=next;
  }
  const wg=read(runtime+'wg-client.json'),ov=read('/run/firewalla-openvpn-client/active');
  const client=wg?.installed?'WireGuard':ov?'OpenVPN':null;
  const prefixes=wg?.routes?.prefixes||ov?.p?.routes?.prefixes||[];
  let applied=true;
  try {audit();} catch {applied=false;}
  return {state,client,prefixes,applied};
}
function selftest(lan) {
  const groups={items:[{uid:'1',members:['02:00:00:00:00:01','02:00:00:00:00:02']}]};
  for (const strictVPN of [false,true]) for (const defaultVpn of [true,false]) {
    const text=render({revision:1,defaultVpn,strictVPN,rules:[{scope:'tag:1',state:true},
      {scope:'02:00:00:00:00:01',state:null}]},groups,lan);
    nft(['-f','-'],text);
    fingerprint(text);
    nft(['delete','table',strictVPN?'inet':'ip',table]);
  }
}
module.exports={prepare,empty,check,change,referenced,render,commit,sync,cleanup,audit,handle,selftest};
