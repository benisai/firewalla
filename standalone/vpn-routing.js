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
const base='/etc/firewalla/',runtime='/run/firewalla-network/';
const filename='vpn-routes.json',table='firewalla_vpn_routes';
const marker=runtime+'vpn-routes-owner',digest=runtime+'vpn-routes-digest';
const empty={revision:0,defaultVpn:true,rules:[]};
const read=(f,def)=>fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):def;
const group=s=>/^tag:[1-9]\d{0,15}$/.test(s);
const settings=(path=base)=>check(read(path+filename,empty));
const memberships=()=>read(base+'device-groups.json',{items:[]});
const plan=()=>router(read(base+'network.json'));
const hash=s=>createHash('sha256').update(s).digest('hex');

function check(s) {
  if (!exact(s,['revision','defaultVpn','rules'])||!Number.isSafeInteger(s.revision)||s.revision<0||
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
  if (old.revision!==input.revision) throw Error('Refresh VPN routing');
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
  if (s.defaultVpn&&!exceptions.length) return null;
  // Both clients mark original main-LAN packets at mangle priority -150.
  // Clear only their shared bit, before WAN policy classification at -90.
  const match=exceptions.length?'ether saddr '+(s.defaultVpn?'':'!= ')+'{ '+exceptions.join(', ')+' } ':'';
  const clear='0x'+(~Number(bit)>>>0).toString(16);
  return ['create table ip '+table,
    'add chain ip '+table+' select_vpn { type filter hook prerouting priority -140; policy accept; }',
    'add rule ip '+table+' select_vpn iifname "'+lan+'" ip saddr '+network+' ct direction original meta mark & '+
      bit+' != 0 '+match+'meta mark set meta mark & '+clear,''].join('\n');
}

function fingerprint(text) {
  return hash(text+nft(['-n','-s','list','table','ip',table]));
}
function install(text) {
  classifier(table,marker)(text);
  if (text) save(digest,fingerprint(text));
  else fs.rmSync(digest,{force:true});
}
function sync(groups=memberships()) {
  const s=settings();
  if (!s.rules.length&&s.defaultVpn&&!fs.existsSync(marker)) return;
  install(render(s,groups,plan()));
}
function cleanup() {install(null);}
function audit() {
  const text=render(settings(),memberships(),plan());
  if (Boolean(text)!==fs.existsSync(marker)||text&&(!fs.existsSync(digest)||fs.readFileSync(digest,'utf8')!==fingerprint(text)))
    throw Error('VPN routing policy missing or changed');
}
function commit(previous,next,groups,lan,persist,apply=install) {
  const old=render(previous,groups,lan),wanted=render(next,groups,lan);
  try {apply(wanted);persist(next);}
  catch(err) {apply(old);throw err;}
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
  for (const defaultVpn of [true,false]) {
    const text=render({revision:1,defaultVpn,rules:[{scope:'tag:1',state:true},
      {scope:'02:00:00:00:00:01',state:null}]},groups,lan);
    nft(['-f','-'],text);
    fingerprint(text);
    nft(['delete','table','ip',table]);
  }
}
module.exports={empty,check,change,referenced,render,commit,sync,cleanup,audit,handle,selftest};
