'use strict';
const fs=require('node:fs'),{execFileSync}=require('node:child_process');
const table='inet firewalla_guest';
const form=()=>({title:'Guest portal',note:'Use a dedicated DHCP VLAN. Guests accept local terms over HTTP for timed internet access. Local network forwarding and IPv6 are blocked. Enable client isolation on the access point.',
  fields:[['lan','Guest VLAN','vlan'],['minutes','Access minutes (1–1440)','number','60']]});
function validate({lan,minutes},ctx,old={}) {
  const l=require('./services').link(ctx,lan);
  if (require('./vlan-vpn').active().some(s=>s.lan===lan)) throw Error('Choose a VLAN without VPN routing');
  if (!l.vid||!/^fwv[1-9]\d{0,3}$/.test(lan)) throw Error('Choose a dedicated guest VLAN');
  if (old.enabled&&old.lan!==lan) throw Error('Disable the previous guest portal first');
  if (!/^\d{1,4}$/.test(minutes)||+minutes<1||+minutes>1440) throw Error('Choose 1–1440 minutes');
  return {lan,minutes:+minutes};
}
function nft(input) {
  execFileSync('/usr/sbin/nft',['-f','-'],{input,timeout:4000,stdio:'pipe'});
}
function guard(l,wan) {
  if (!/^fwv[1-9]\d{0,3}$/.test(l.lan)||!l.vid||!/^[a-zA-Z0-9_.-]{1,15}$/.test(wan)||!wan)
    throw Error('Guest interface unavailable');
  const input='iifname "'+l.lan+'" ',output='oifname "'+l.lan+'" ';
  return [
    'add table '+table,'delete table '+table,'add table '+table,
    'add set '+table+' guests { type ether_addr . ipv4_addr; flags timeout; size 512; }',
    'add set '+table+' replies { type ipv4_addr; flags timeout; size 512; }',
    'add chain '+table+' forward { type filter hook forward priority -50; policy accept; }',
    'add rule '+table+' forward '+input+'oifname "'+wan+'" ip saddr '+l.network+' ether saddr . ip saddr @guests return',
    'add rule '+table+' forward '+input+'drop',
    'add rule '+table+' forward '+output+'iifname "'+wan+'" ip daddr @replies ct state established,related return',
    'add rule '+table+' forward '+output+'drop',
    'add chain '+table+' portal { type nat hook prerouting priority -110; policy accept; }',
    'add rule '+table+' portal '+input+'ether saddr . ip saddr @guests return',
    'add rule '+table+' portal '+input+'ip saddr '+l.network+' tcp dport 80 redirect to :8890',''
  ].join('\n');
}
function remove() { nft('add table '+table+'\ndelete table '+table+'\n'); }
function beforeAddress(l,wan) {
  const path='/etc/firewalla/service-guest.json';
  if (fs.existsSync(path)) {
    const s=JSON.parse(fs.readFileSync(path));
    if (s.enabled&&s.lan===l.lan) nft(guard(l,wan));
  }
}
function grant(ip,mac,leases,s,now) {
  if (!require('node:net').isIPv4(ip)) throw Error('Invalid peer');
  require('./quarantine').validate([mac]);
  const lease=leases.split('\n').map(line=>line.split(/\s+/)).find(row=>row[2]===ip&&row[1]?.toUpperCase()===mac);
  const ttl=Math.min(s.minutes*60,Number(lease?.[0])-Math.floor(now/1000));
  if (!Number.isSafeInteger(ttl)||ttl<1) throw Error('Current DHCP lease required');
  return 'add element '+table+' guests { '+mac+' . '+ip+' timeout '+ttl+'s }\n'+
    'add element '+table+' replies { '+ip+' timeout '+ttl+'s }\n';
}
function launch(s,ctx,root,spawn) {
  const l=require('./services').link(ctx,s.lan);
  validate(s,ctx);
  nft(guard(l,ctx.wan));
  const worker=spawn(process.execPath,['--no-addons',__filename,l.gateway,String(s.minutes)],
    {uid:65534,gid:65534,env:{},stdio:['ignore','ignore','inherit','ipc']});
  worker.on('message',({ip,id})=>{
    let ok=false;
    try {
      if (!require('node:net').isIPv4(ip)) throw Error('Bad peer');
      const [peer]=JSON.parse(execFileSync('/usr/sbin/ip',['-j','neigh','show','to',ip,'dev',l.lan],{timeout:2000}));
      const leases=fs.readFileSync(l.root+'.leases','utf8');
      nft(grant(ip,peer.lladdr.toUpperCase(),leases,s,Date.now()));
      ok=true;
    } catch { /* Leave the gate closed on missing or inconsistent identity. */ }
    if (worker.connected) worker.send({id,ok});
  });
  return worker;
}
function rules(s,ctx) {
  const l=require('./services').link(ctx,s.lan);
  return [['filter','FIREWALLA_IN','-i',l.lan,'-s',l.network,'-d',l.gateway,'-p','tcp','--dport','8890','-j','RETURN']];
}
function serve(gateway,minutes) {
  const crypto=require('node:crypto'),tokens=new Map(),pending=new Map();
  const page=file=>fs.readFileSync(__dirname+'/../extension/captiveportal/pages/'+file+'.html','utf8');
  const layout=page('layout').replace('{{title}}','Guest internet');
  const login=page('login').replace('{{logo}}','').replace('{{heading}}','Guest internet')
    .replace('{{text}}','Accept the guest terms to connect for up to '+minutes+' minutes. Use this network lawfully and respect other guests.')
    .replace('{{button}}','Accept and connect');
  const host=gateway+':8890';
  process.on('message',({id,ok})=>{pending.get(id)?.(ok);});
  const server=require('node:http').createServer({requestTimeout:5000,headersTimeout:5000},(req,res)=>{
    const ip=req.socket.remoteAddress;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
    if (req.method==='GET') {
      if (req.headers.host!==host) return res.writeHead(302,{Location:'http://'+host+'/'}).end();
      const id=crypto.randomUUID();
      if (tokens.size>=512) tokens.delete(tokens.keys().next().value);
      tokens.set(ip,{id,until:Date.now()+300000});
      return res.end(layout.replace('{{content}}',login.replace('/ok','/ok/'+id)));
    }
    const token=tokens.get(ip);
    if (req.method!=='POST'||req.headers.host!==host||!token||token.until<Date.now()||
      req.url!=='/ok/'+token.id||pending.size>=16) return res.writeHead(403).end();
    tokens.delete(ip);
    const id=token.id;
    const timer=setTimeout(()=>pending.get(id)?.(false),6000);
    pending.set(id,ok=>{
      clearTimeout(timer); pending.delete(id);
      res.end(layout.replace('{{content}}',ok?'Connected. You can close this page.':'Unable to confirm your lease. Reconnect and try again.'));
    });
    process.send({id,ip});
  });
  server.maxConnections=64;
  server.listen(8890,gateway);
}
if (require.main===module) serve(process.argv[2],Number(process.argv[3]));
module.exports={form,validate,guard,beforeAddress,grant,remove,launch,rules,health:s=>({healthy:true,message:s.lan+' · '+s.minutes+' min'})};
