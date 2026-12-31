'use strict';

const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {isIP}=require('node:net');
const {Address6}=require('ip-address');
const {isLocalDomainSuffixValid,isReservedLocalHostname}=require('../util/domainRules');
const entries=require('../net2/hostsFile');
const {ipv4Servers}=require('../firerouter/plugins/dns/render');
const doh=require('./doh');

const file='/etc/firewalla/local-dns.json',dir='/run/firewalla-network/';
const hosts=dir+'local.hosts',router=dir+'dnsmasq.conf',plain='/run/firewalla-dns-policy/plain.conf';
const root='/etc/firewalla/adblock/',directive='addn-hosts='+hosts;
const empty={revision:0,records:[],servers:[]};
const read=path=>fs.existsSync(path)?fs.readFileSync(path,'utf8'):'';
const settings=()=>fs.existsSync(file)?JSON.parse(read(file)):empty;
const exact=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&
  keys.every(k=>Object.hasOwn(v,k));

function address(raw) {
  const ip=typeof raw==='string'?raw.trim():'';
  if (isIP(ip)===4 && !/^(0|127)\.|^169\.254\./.test(ip) && +ip.split('.')[0]<224 &&
      ipv4Servers([ip]).length) return ip;
  if (isIP(ip)===6 && /^[0-9a-f:]+$/i.test(ip)) {
    const normalized=new Address6(ip).correctForm();
    if (/^(?:[23][0-9a-f]{3}|f[cd][0-9a-f]{2}):/.test(normalized)) return normalized;
  }
  throw Error('Enter a unicast IPv4 or IPv6 address');
}
function record(item) {
  if (!exact(item,['name','ip'])||typeof item.name!=='string') throw Error('Invalid DNS record');
  let name=item.name.trim().toLowerCase().replace(/\.$/,'');
  if (!name.includes('.')) name+='.home.arpa';
  if (!isLocalDomainSuffixValid(name)||isReservedLocalHostname(name)||!/^([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(name)||
      /(^|\.)-|-(\.|$)|\.(local|invalid|ip6\.arpa|in-addr\.arpa)$/.test(name))
    throw Error('Use a DNS name such as printer.home.arpa');
  return {name,ip:address(item.ip)};
}
function servers(list,local=[]) {
  if (!Array.isArray(list)||list.length>3) throw Error('Choose up to three DNS servers');
  const ips=list.map(address);
  if (new Set(ips).size!==ips.length||ips.some(ip=>local.includes(ip)))
    throw Error('Duplicate server or DNS loop to this router');
  return ips;
}
function change(state,input,local=[]) {
  if (!exact(input,['revision','index','item'])||state.revision!==input.revision) throw Error('Refresh DNS settings');
  const {index,item}=input;
  const records=state.records.slice();
  let upstream=state.servers;
  if (index==='servers') upstream=servers(item,local);
  else if (index===null) {
    const next=record(item);
    if (records.length>=128) throw Error('Maximum 128 records');
    if (records.some(r=>r.name===next.name&&r.ip===next.ip)) throw Error('Record already exists');
    records.push(next);
  } else if (Number.isInteger(index)&&records[index]&&item===null) records.splice(index,1);
  else throw Error('Invalid DNS edit');
  return {revision:state.revision+1,records,servers:upstream};
}
function hostText(state) {
  return state.records.map(item=>{
    const {name,ip}=record(item);
    const [alias,...domain]=name.split('.');
    const v4=isIP(ip)===4;
    return entries([{ip:v4?ip:'',iface:{}}],[alias],v4?[]:[ip],domain.join('.')).join('\n')+'\n';
  }).join('');
}
function upstream(state,defaults) {
  return state.servers.length?servers(state.servers).map(ip=>'server='+ip+'\n').join(''):defaults;
}
function attach(conf,state,shared) {
  const text=shared?conf.replace(/^server=[^/\n].*\n/gm,'')+'servers-file='+root+'upstream\n':
    state.servers.length?doh.replace(conf,upstream(state)):conf;
  return text+directive+'\n';
}
function prepare(p,conf) {
  const state=settings();
  if (!p.vid) require('./addressing').save(hosts,hostText(state),0o644);
  const managed=fs.existsSync('/etc/systemd/system/firewalla-network.service.d/doh.conf');
  // The primary listener gets its own combined servers file in doh.prepare.
  return attach(conf,managed?empty:state,managed&&!!p.vid);
}
function status(state=settings()) {
  const managed=doh.status();
  const attached=read(router).includes(directive)&&(!fs.existsSync(plain)||read(plain).includes(directive));
  const current=managed.ready?doh.upstreams(read(root+'upstream')):doh.upstreams(read(router));
  const original=doh.defaults(read(router))||doh.upstreams(require('../firerouter/core/ubuntu')
    .render(JSON.parse(read('/etc/firewalla/network.json'))).dnsmasq);
  const pending=!attached||!fs.existsSync(hosts)||read(hosts)!==hostText(state)||
    current!==doh.target(managed.provider,upstream(state,original));
  return {...state,pending,provider:managed.provider,active:current.trim().split('\n').filter(Boolean).map(s=>s.slice(7))};
}

async function commit(old,next,io) {
  const records=JSON.stringify(old.records)!==JSON.stringify(next.records);
  const install=async state=>{
    if (records) {
      io.hosts(hostText(state));
      if (io.attached) io.reload();
    } else if (io.managed) await io.switch(upstream(state,io.original));
  };
  try {
    await install(next);
    io.save(next);
  } catch(err) {
    await install(old);
    throw err;
  }
}
function reload() {
  const files=fs.readdirSync(dir).filter(f=>/^vlan-[1-9]\d{0,3}\.ready$/.test(f));
  const listeners=[['firewalla-network',router],['firewalla-dns-plain',plain],
    ...files.map(f=>['firewalla-vlan@'+Number(f.slice(5,-6)),dir+f.slice(0,-6)+'.conf'])];
  for (const [unit,path] of listeners) if (read(path).includes(directive))
    execFileSync('/usr/bin/systemctl',['kill','--kill-whom=main','--signal=HUP',unit],{timeout:3000});
}
async function edit(input) {
  if (fs.existsSync('/etc/firewalla/safeguard-checkpoint')) throw Error('Network trial pending');
  const old=settings(),managed=doh.status();
  const local=Object.values(require('node:os').networkInterfaces()).flat().map(a=>a.address)
    .concat(require('./addressing').links().map(p=>p.gateway));
  let next;
  try { next=change(old,input,local); }
  catch(err) { return {error:err.message}; }
  const save=require('./addressing').save;
  if (!read(router).includes(directive)) {
    // Old listeners lack addn-hosts and may still run the IPv4-only native parser.
    save(file,JSON.stringify(next));
    return status(next);
  }
  await commit(old,next,{
    attached:true,managed:managed.ready&&managed.provider==='off',
    original:doh.defaults(read(router)),hosts:text=>save(hosts,text,0o644),reload,
    switch:original=>doh.switchProvider('off',original,{
      read:key=>read(root+key),write:(key,text)=>doh.write(root+key,text),
      check:input=>execFileSync('/usr/sbin/dnsmasq',['--test','--conf-file=-'],{input,timeout:8000,stdio:'pipe'}),
      signal:doh.signal
    }),save:s=>save(file,JSON.stringify(s))
  });
  return status(next);
}
function audit() {
  if (!fs.existsSync(file)) return;
  const state=status();
  if (state.pending) throw Error('Local DNS settings pending or inconsistent. Check the network service and reboot.');
  const shared='servers-file='+root+'upstream';
  if (doh.status().ready && doh.upstreams(read(root+'servers'))!==read(root+'upstream'))
    throw Error('Filtered and exempt DNS servers differ');
  for (const name of fs.readdirSync(dir).filter(f=>/^vlan-[1-9]\d{0,3}\.ready$/.test(f))) {
    const text=read(dir+name.slice(0,-6)+'.conf');
    if (!text.includes(directive) || (text.includes(shared)?doh.upstreams(text)!=='':
        doh.upstreams(text)!==doh.upstreams(read(router)))) throw Error('VLAN DNS configuration drift');
  }
}
function handle(input) {
  require('./lan-web').profile();
  if (input==='list') return status();
  return JSON.parse(execFileSync('/usr/bin/flock',['-w','8',root+'update.lock',process.execPath,
    '--no-addons',__filename,'edit'],{input:JSON.stringify(input),encoding:'utf8',timeout:26000}));
}
module.exports={audit,empty,change,hostText,servers,attach,prepare,settings,commit,upstream,handle,directive,hosts};
if (require.main===module) {
  if (process.argv[2]!=='edit'||process.getuid()!==0) throw Error('Privileged DNS helper required');
  edit(JSON.parse(fs.readFileSync(0,'utf8'))).then(s=>process.stdout.write(JSON.stringify(s)));
}
