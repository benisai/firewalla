'use strict';

const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {isIPv4}=require('node:net');
const addr=require('./addressing');
const portforward=require('../extension/portforward/rules');
const masquerade=require('../firerouter/plugins/nat/masquerade');
const {applyTables}=require('./dns-policy');

const file='/etc/firewalla/nat.json',journal='/run/firewalla-network/nat.json';
const empty={revision:0,items:[]};
const read=(path,fallback)=>fs.existsSync(path)?JSON.parse(fs.readFileSync(path,'utf8')):fallback;
const save=(path,state)=>state?addr.save(path,JSON.stringify(state)):fs.rmSync(path,{force:true});
const pre='FW_PRERT_PORT_FORWARD',post='FW_POSTROUTING_PORT_FORWARD',guard='FW_PF_IN';
const hook='FIREWALLA_FWD -m conntrack --ctstate DNAT -j '+guard;
const port=n=>Number.isInteger(n)&&n>0&&n<=65535;
const number=ip=>ip.split('.').reduce((n,b)=>n*256+Number(b),0);
const inPool=(p,ip)=>number(ip)>=number(p.range.from)&&number(ip)<=number(p.range.to);

function context() {
  const links=addr.links(),vlans=read('/etc/firewalla/vlans.json',{items:[]}).items;
  for (const p of links.filter(l=>!l.wanOnly)) {
    p.range=p.vid?vlans.find(v=>v.vid===p.vid).ipv4:read('/etc/firewalla/network.json').dhcp[p.lan].range;
    p.ready=p.online&&addr.attached(p);
  }
  const ssh=Number(require('./hardening').management(read('/etc/firewalla/hardening.json').connection).port);
  return {links,ssh,reservations:read('/etc/firewalla/addressing.json',addr.empty).reservations};
}
function validate(items,{links,ssh,reservations}) {
  if (!Array.isArray(items)||items.length>64) throw Error('Maximum 64 rules');
  const seen=new Set();
  for (const r of items) {
    const p=links.find(l=>!l.wanOnly&&l.lan===r?.lan);
    if (!p||typeof r.enabled!=='boolean') throw Error('Invalid LAN or rule');
    let key;
    if (r.type==='bypass'&&addr.exact(r,['type','lan','wan','dst','enabled'])) {
      if (!links.some(l=>l.wanOnly&&l.lan===r.wan)) throw Error('Invalid WAN');
      addr.destination(r.dst);
      key=[r.lan,r.wan,r.dst].join('/');
    } else {
      if (!addr.exact(r,['type','lan','protocol','dport','toIP','toPort','source','loopback','enabled'])||
          r.type!=='forward'||!['tcp','udp'].includes(r.protocol)||!port(r.dport)||!port(r.toPort)||
          typeof r.loopback!=='boolean'||!addr.usable(p,r.toIP)) throw Error('Invalid port or LAN target');
      if (r.protocol==='udp'&&require('./wireguard').reserved(r.dport)) throw Error('WireGuard server port in use');
      if (r.protocol==='udp'&&require('./openvpn').reserved(r.dport)) throw Error('OpenVPN server port in use');
      if ((r.protocol==='tcp'?[22,ssh,80]:[67,68]).includes(r.dport)||r.dport===53)
        throw Error('Reserved router port');
      if (r.source!=='') addr.destination(r.source);
      if (inPool(p,r.toIP)&&!reservations.some(a=>a.lan===r.lan&&a.ip===r.toIP))
        throw Error('Reserve this DHCP address under Addressing first');
      key=r.protocol+'/'+r.dport;
    }
    if (seen.has(key)) throw Error('Duplicate port or NAT exception');
    seen.add(key);
  }
}
function change(state,input,ctx) {
  if (!addr.exact(input,['revision','index','item'])||input.revision!==state.revision)
    throw Error('Refresh NAT rules');
  const items=state.items.slice(),{index,item}=input;
  if (index===null && item?.enabled===false) items.push(item);
  else if (Number.isInteger(index)&&items[index]&&item===null) items.splice(index,1);
  else if (Number.isInteger(index)&&items[index]&&typeof item==='boolean') {
    const r=items[index];
    if (item) {
      const p=ctx.links.find(l=>l.lan===r.lan);
      if (!p?.online) throw Error('LAN offline');
      if (r.type==='forward' && inPool(p,r.toIP)&&!p.ready) throw Error('Reservation pending network restart');
      if (r.type==='forward' && !ctx.links.find(l=>l.wanOnly)?.gateway) throw Error('Primary WAN offline');
    }
    items[index]={...r,enabled:item};
  } else throw Error('Add a disabled rule or select an existing rule');
  validate(items,ctx);
  return {revision:state.revision+1,items};
}

function render(items,ctx) {
  validate(items,ctx);
  const wan=ctx.links.find(l=>l.wanOnly);
  const nat={chains:[pre,post],hooks:['PREROUTING -j '+pre,'POSTROUTING -j '+post],lines:[]};
  const filter={chains:[guard],hooks:[hook],lines:[]};
  const add=line=>filter.lines.push('-A '+guard+' '+line);
  for (const r of items.filter(r=>r.enabled)) {
    const {lan,protocol,dport,toIP,toPort,source}=r;
    const {network}=ctx.links.find(l=>l.lan===lan);
    if (r.type==='bypass') {
      nat.lines.push('-A '+post+' -s '+network+' -d '+r.dst+' -o '+r.wan+' -j ACCEPT');
      continue;
    }
    for (const local of r.loopback&&isIPv4(wan.gateway)?[false,true]:[false]) {
      const input=local?lan:wan.lan,src=local?network:source;
      const rule=portforward.base({protocol,dport,operation:'-A',extIP:local?wan.gateway:null})
        .chn(pre).iif(input).mdl('addrtype','--dst-type LOCAL'+(local?'':' --limit-iface-in'));
      if (src) rule.src(src);
      nat.lines.push('-A '+portforward.forward(rule,toIP,toPort).essential());
      const ct=' -m conntrack --ctproto '+protocol+' --ctorigdstport '+dport+(local?' --ctorigdst '+wan.gateway:'');
      const incoming='-i '+input+' -o '+lan+(src?' -s '+src:'')+' -d '+toIP+' -p '+protocol+
        ' --dport '+toPort+ct+' --ctdir ORIGINAL --ctstate NEW,ESTABLISHED';
      if (local) {
        const args=masquerade(network,lan,'firewalla-hairpin');
        args.splice(-2,0,'-d',toIP,'-p',protocol,'--dport',toPort,ct.trim(),'--ctdir','ORIGINAL','--ctstate','DNAT');
        nat.lines.push('-A '+post+' '+args.join(' '));
        add(incoming+' -j FIREWALLA_POLICY');
      }
      add(incoming+' -j ACCEPT');
      // WAN replies must still pass the normal device and outbound rules.
      add('-i '+lan+' -o '+input+' -s '+toIP+' -p '+protocol+' --sport '+toPort+ct+
        ' --ctdir REPLY --ctstate ESTABLISHED -j '+(local?'ACCEPT':'RETURN'));
    }
  }
  // Keep revoked DNAT sessions out of the generic established-traffic rules.
  add('-j DROP');
  return {filter,nat};
}
function commit(next,old,persist,run) {
  const apply=(a,b)=>applyTables(a,b,x=>x,run);
  apply(next,old);
  try { persist(); }
  catch(err) { apply(old,next); throw err; }
}
function sync(next,ctx,persist) {
  const old=read(journal,null);
  if (!old && !next?.items.some(r=>r.enabled)) return persist();
  const specs=next?render(next.items,ctx):null;
  commit(specs,old,()=>{
    save(journal,specs);
    try { persist(); } catch(err) { save(journal,old); throw err; }
  });
}
function lifecycle(open) {
  const state=open?read(file,empty):null;
  if (!fs.existsSync(journal)&&!state?.items.some(r=>r.enabled)) return;
  sync(state,open?context():null,()=>{});
}
function referenced(lan,ip) {
  return read(file,empty).items.some(r=>ip?r.lan===lan&&r.toIP===ip:r.lan===lan||r.wan===lan);
}
function handle(input,locked=false) {
  if (!locked && input!=='list')
    return JSON.parse(require('./segments').locked(__filename,['edit'],JSON.stringify(input)));
  require('./lan-web').profile();
  const state=read(file,empty),ctx=context();
  if (input==='list') {
    const active=read(journal,null);
    const synced=!active?!state.items.some(r=>r.enabled):JSON.stringify(active)===JSON.stringify(render(state.items,ctx));
    return {...state,synced,links:ctx.links.map(({lan,label,network,wanOnly})=>({lan,label,network,wanOnly}))};
  }
  if (fs.existsSync('/etc/firewalla/safeguard-checkpoint')) throw Error('Network trial pending');
  let next;
  try { next=change(state,input,ctx); }
  catch(err) { return {error:err.message}; }
  require('./routed-lan').guards();
  sync(next,ctx,()=>save(file,next));
  return handle('list');
}
function audit() {
  const specs=read(journal,null),{items}=read(file,empty);
  if (!specs&&!items.some(r=>r.enabled)) return false;
  if (!specs||JSON.stringify(specs)!==JSON.stringify(render(items,context()))) throw Error('NAT configuration drift');
  for (const [table,{chains,hooks,lines}] of Object.entries(specs)) {
    const ipt=(...args)=>execFileSync('/usr/sbin/iptables',['-w','5','-t',table,...args],{encoding:'utf8'});
    for (const line of [...hooks,...lines.map(l=>l.slice(3))]) ipt('-C',...line.split(' '));
    for (const chain of chains) {
      const listed=ipt('-S',chain).split('\n').filter(l=>l.startsWith('-A '));
      const targets=lines.filter(l=>l.startsWith('-A '+chain+' ')).map(l=>l.split(' -j ')[1].split(' ')[0]);
      if (listed.some((l,i)=>l.split(' -j ')[1]?.split(' ')[0]!==targets[i]))
        throw Error('NAT target order changed');
      if (listed.length!==targets.length) throw Error('Unexpected NAT rules');
    }
  }
  return true;
}
function selftest() {
  const ctx={links:[{lan:'testlan',network:'10.20.0.0/24',gateway:'10.20.0.1',range:{from:'10.20.0.100',to:'10.20.0.249'}},
    {wanOnly:true,lan:'testwan',gateway:'192.0.2.1'}],ssh:22,reservations:[]};
  const specs=render([{type:'forward',lan:'testlan',protocol:'tcp',dport:8443,toIP:'10.20.0.5',toPort:443,
    enabled:true,source:'',loopback:true},{type:'bypass',lan:'testlan',wan:'testwan',dst:'192.0.2.0/24',enabled:true}],ctx);
  applyTables(specs,null,x=>x);
  applyTables(render([],ctx),specs,x=>x);
  applyTables(null,specs,x=>x);
}
module.exports={empty,change,render,commit,handle,lifecycle,referenced,audit,selftest,hook};
if (require.main===module) {
  if (process.argv[2]!=='edit'||process.argv[3]!=='locked'||process.getuid()!==0) throw Error('Expected NAT helper');
  fs.writeFileSync(1,JSON.stringify(handle(JSON.parse(fs.readFileSync(0,'utf8')),true)));
}
