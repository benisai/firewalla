'use strict';

const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {isIPv4}=require('node:net');
const {Address4}=require('ip-address');
const {subnet,render}=require('../firerouter/core/ubuntu');
const mtu=require('../firerouter/plugins/interface/wg_mtu');
const encode=require('../extension/wireguard/render');
const masq=require('../firerouter/plugins/nat/masquerade');
const {save,exact,links}=require('./addressing');
const routing=require('./routed-lan');
const root='/etc/firewalla/',runtime='/run/firewalla-network/';
const read=(path,def)=>fs.existsSync(path)?JSON.parse(fs.readFileSync(path,'utf8')):def;
const write=(path,value)=>save(path,JSON.stringify(value));
const run=(cmd,args,input)=>execFileSync(cmd,args,{input,encoding:'utf8',timeout:6000,stdio:'pipe'}).trim();
const ip=(...args)=>run('/usr/sbin/ip',args);
const wg=(...args)=>run('/usr/bin/wg',args);
const ipt=(...args)=>run('/usr/sbin/iptables',['-w','5',...args]);
const keyOK=k=>typeof k==='string'&&/^[A-Za-z0-9+/]{43}=$/.test(k)&&
  Buffer.from(k,'base64').toString('base64')===k&&Buffer.from(k,'base64').some(Boolean);
const port=n=>Number.isInteger(n)&&n>=1&&n<=65535;
const endpoint=host=>typeof host==='string'&&host.length<=253&&(isIPv4(host)||
  (/^[a-z0-9.-]+$/i.test(host)&&/[a-z]/i.test(host.split('.').at(-1))&&host.split('.').every(label=>
    label.length>0&&label.length<=63&&!label.startsWith('-')&&!label.endsWith('-'))));
const overlap=(a,b)=>new Address4(a).isInSubnet(new Address4(b))||new Address4(b).isInSubnet(new Address4(a));
const empty={revision:0,enabled:false,address:'10.189.0.1/24',listenPort:51820,endpoint:'',peers:[]};

function checkServer(s,ctx) {
  if (!exact(s,Object.keys(empty))||typeof s.enabled!=='boolean'||!Number.isSafeInteger(s.revision)||
      typeof s.address!=='string'||!s.address.endsWith('/24')||! /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s.address)||
      !port(s.listenPort)||s.listenPort<1024||s.endpoint!==''&&!endpoint(s.endpoint)||
      !Array.isArray(s.peers)||s.peers.length>64) throw Error('Use a private /24, valid endpoint and UDP port 1024–65535');
  const local=subnet(s.address);
  if (ctx.networks.some(n=>overlap(local.network,n))) throw Error('Tunnel network overlaps an existing route');
  if (ctx.ports.includes(s.listenPort)) throw Error('UDP port already forwarded');
  const ips=new Set([local.ip]),keys=new Set([ctx.publicKey]);
  for (const peer of s.peers) {
    if (!exact(peer,['name','publicKey','ip','internet'])||typeof peer.name!=='string'||
        !/^[a-z0-9][a-z0-9 ._-]{0,39}$/i.test(peer.name)||!keyOK(peer.publicKey)||keys.has(peer.publicKey)||
        !local.usable(peer.ip)||ips.has(peer.ip)||typeof peer.internet!=='boolean')
      throw Error('Use a unique peer public key and a free tunnel address');
    ips.add(peer.ip);
    keys.add(peer.publicKey);
  }
  return s;
}
function changeServer(old,input,ctx) {
  if (!exact(input,['revision','action','value'])||input.revision!==old.revision) throw Error('Refresh WireGuard');
  const {action,value}=input;
  const s={...old,revision:old.revision+1,peers:old.peers.slice()};
  if (action==='save'&&exact(value,['address','listenPort','endpoint'])) Object.assign(s,value);
  else if (action==='enable'&&typeof value==='boolean') s.enabled=value;
  else if (action==='add') s.peers.push(value);
  else if (action==='remove'&&Number.isInteger(value)&&s.peers[value]) s.peers.splice(value,1);
  else throw Error('Invalid server change');
  if (!s.peers.length) {
    if (action==='enable'&&value) throw Error('Add a peer before enabling');
    s.enabled=false;
  }
  if (action==='enable'&&!value) return s;
  return checkServer(s,ctx);
}
function serverPlan(s,{plan:{lan,wan,gateway,network}}) {
  const dev='fwgs0',tunnel=subnet(s.address);
  const filter=[['FIREWALLA_IN','-i',wan,'-p','udp','--dport',String(s.listenPort),'-m','addrtype','--dst-type','LOCAL',
    '--limit-iface-in','-m','conntrack','--ctstate','NEW','-j','RETURN']];
  for (const proto of ['udp','tcp']) filter.push(['FIREWALLA_IN','-i',dev,'-s',tunnel.network,'-d',gateway,'-p',proto,'--dport','53','-j','RETURN']);
  const nat=[];
  for (const peer of s.peers) {
    // Each peer authenticates exactly one /32. Only replies may travel back.
    for (const out of peer.internet?[lan,wan]:[lan]) {
      const dst=out===lan?network:'0.0.0.0/0';
      const pair=['FIREWALLA_FWD','-i',dev,'-o',out,'-s',peer.ip,'-d',dst,
        '-m','conntrack','--ctdir','ORIGINAL','--ctstate','NEW,ESTABLISHED'];
      filter.push([...pair,'-j','FIREWALLA_POLICY'],
        [...pair,'-j','ACCEPT'],
        ['FIREWALLA_FWD','-i',out,'-o',dev,'-s',dst,'-d',peer.ip,'-m','conntrack','--ctdir','REPLY','--ctstate','ESTABLISHED,RELATED','-j','ACCEPT']);
    }
    if (peer.internet) nat.push(masq(peer.ip+'/32',wan,'firewalla-wgs'));
  }
  return {dev,address:s.address,listenPort:s.listenPort,filter,nat,
    peers:s.peers.map(p=>({publicKey:p.publicKey,allowedIPs:[p.ip+'/32']}))};
}
const server={id:'server',dev:'fwgs0',empty,change:changeServer,check:checkServer,plan:serverPlan};
const roles=[server];

function context(role) {
  const plan=render(read(root+'network.json'));
  const networks=[require('./hardening').management(read(root+'hardening.json').connection).client+'/32',...links().map(l=>l.network),...routing.routes().filter(r=>r.dev!==role.dev).map(r=>r.dst),
    ...read(root+'addressing.json',{routes:[]}).routes.map(r=>r.dst)].filter(n=>n&&n!=='default'&&n!=='0.0.0.0/0');
  const ports=read(root+'nat.json',{items:[]}).items.filter(r=>r.protocol==='udp').map(r=>r.dport);
  return {plan,networks,ports};
}
function reserved(port) {
  const s=read(root+'wg-server.json',empty);
  return s.enabled&&s.listenPort===port;
}
function identity(path,create=false) {
  if (!fs.existsSync(path)) {
    if (!create) return null;
    fs.writeFileSync(path,wg('genkey')+'\n',{mode:0o600,flag:'wx',flush:true});
  }
  const st=fs.lstatSync(path);
  if (st.uid!==0||!st.isFile()||(st.mode&0o077)) throw Error('Unsafe WireGuard key permissions');
  const privateKey=fs.readFileSync(path,'utf8').trim();
  if (!keyOK(privateKey)) throw Error('Invalid WireGuard identity');
  const publicKey=run('/usr/bin/wg',['pubkey'],privateKey+'\n');
  return {privateKey,publicKey};
}
function configure(p,identity,path) {
  // Never use argv or the journal for private material.
  const body=encode({privateKey:identity.privateKey,listenPort:p.listenPort},p.peers);
  const fd=fs.openSync(path,'wx',0o600);
  try {
    fs.writeFileSync(fd,body);
    wg('setconf',p.dev,path);
  } catch { throw Error('WireGuard rejected the configuration'); }
  finally { fs.closeSync(fd); fs.unlinkSync(path); }
}
function transaction(rows,add) {
  const lines=['*filter'];
  for (const chain of new Set(rows.map(r=>r[0]))) {
    // Keep DNS and policy hooks in their original positions. Replace the
    // terminal guard in the same atomic commit that adds the new rows.
    if (add) lines.push('-D '+chain+' -j DROP');
    for (const row of rows.filter(r=>r[0]===chain)) lines.push((add?'-A ':'-D ')+row.join(' '));
    if (add) lines.push('-A '+chain+' -j DROP');
  }
  return [...lines,'COMMIT',''].join('\n');
}
function rules(p,add) {
  const restore=lines=> {
    for (const extra of [['--test'],[]]) run('/usr/sbin/iptables-restore',['--wait','5','--noflush',...extra],lines);
  };
  const filter=()=>restore(transaction(p.filter,add));
  const nat=on=>{ if (p.nat.length) restore(['*nat',...p.nat.map(r=>(on?'-A ':'-D ')+'POSTROUTING '+r.join(' ')),'COMMIT',''].join('\n')); };
  nat(add);
  try { filter(); } catch(err) { nat(!add); throw err; }
}
function link(dev) {
  return JSON.parse(ip('-j','-d','link','show')).find(l=>l.ifname===dev);
}
function owned(p) {
  const l=link(p.dev);
  if (!l) return false;
  if (l.ifindex!==p.index||l.ifalias!=='firewalla:'+p.dev||l.linkinfo?.info_kind!=='wireguard')
    throw Error('WireGuard interface ownership changed');
  return true;
}
function engine(role,path,keys) {
  function down() {
    const p=read(path);
    if (!p) return;
    const exists=owned(p);
    if (exists) ip('link','set','dev',p.dev,'down');
    if (p.installed) { rules(p,false); p.installed=false; write(path,p); }
    if (exists) ip('link','delete','dev',p.dev);
    fs.unlinkSync(path);
  }
  function up(p) {
    p.installed=false;
    if (fs.existsSync(path)||link(p.dev)) throw Error('WireGuard interface already exists');
    routing.guards();
    ip('link','add','dev',p.dev,'type','wireguard');
    try {
      ip('link','set','dev',p.dev,'alias','firewalla:'+p.dev);
      p.index=link(p.dev).ifindex;
      owned(p);
      write(path,p);
      configure(p,keys,path+'.conf');
      ip('address','add',p.address,'dev',p.dev);
      ip('link','set','dev',p.dev,'mtu',String(mtu));
      rules(p,true);
      p.installed=true;
      write(path,p);
      ip('link','set','dev',p.dev,'up');
    } catch(err) {
      if (p.installed) rules(p,false);
      if (!p.index||owned(p)) ip('link','delete','dev',p.dev);
      fs.rmSync(path,{force:true});
      throw err;
    }
  }
  return {up,down};
}
function transition(old,next,ops,persist) {
  if (old) ops.down();
  try {
    if (next) ops.up(next);
    persist();
  } catch(err) {
    if (next) ops.down();
    if (old) ops.up(old);
    throw err;
  }
}
function stats(dev) {
  const data=new Map();
  for (const line of wg('show',dev,'latest-handshakes').split('\n')) {
    const [key,last]=line.split('\t');
    if (keyOK(key)) data.set(key,{last:Number(last),rx:0,tx:0});
  }
  for (const line of wg('show',dev,'transfer').split('\n')) {
    const [key,rx,tx]=line.split('\t');
    if (data.has(key)) Object.assign(data.get(key),{rx:Number(rx),tx:Number(tx)});
  }
  return Object.fromEntries(data);
}
function paths(role) {
  const base='wg-'+role.id;
  return {file:root+base+'.json',secret:root+base+'.key',journal:runtime+base+'.json'};
}
function handle(role,input) {
  require('./lan-web').profile();
  const {file,secret,journal}=paths(role),s=read(file,role.empty),old=read(journal);
  const ctx=context(role);
  if (input==='list') {
    const running=!!old&&owned(old);
    return {settings:s,publicKey:identity(secret)?.publicKey,lan:ctx.plan.network,dns:ctx.plan.gateway,
      running,stats:running?stats(role.dev):{}};
  }
  if (fs.existsSync(root+'safeguard-checkpoint')) throw Error('Network trial pending');
  let next;
  ctx.publicKey=identity(secret)?.publicKey;
  try { next=role.change(s,input,ctx); }
  catch(err) { return {error:err.message}; }
  const keys=identity(secret,!s.enabled);
  if (next.enabled&&!keys) throw Error('Missing key');
  transition(old,next.enabled?role.plan(next,ctx):null,engine(role,journal,keys),()=>write(file,next));
  return handle(role,'list');
}
function lifecycle(open) {
  for (const role of roles) {
    const {file,secret,journal}=paths(role);
    try {
      if (!open) { engine(role,journal).down(); continue; }
      const s=read(file);
      if (!s?.enabled||fs.existsSync(root+'safeguard-checkpoint')) continue;
      const keys=identity(secret),ctx=context(role);
      ctx.publicKey=keys.publicKey;
      role.check(s,ctx);
      engine(role,journal,keys).up(role.plan(s,ctx));
    } catch(err) { console.error('WireGuard '+role.id+': '+err.message); }
  }
}
function audit() {
  const rows=[];
  for (const role of roles) {
    const {file,secret,journal}=paths(role);
    const s=read(file),p=read(journal);
    if (!p&&!s?.enabled) continue;
    const ctx=context(role),publicKey=identity(secret)?.publicKey;
    if (!s?.enabled||!p?.installed||!owned(p)||wg('show',role.dev,'public-key')!==publicKey)
      throw Error('WireGuard '+role.id+' inactive or replaced');
    role.check(s,{...ctx,publicKey});
    const expected=role.plan(s,ctx);
    if (JSON.stringify(p.filter)!==JSON.stringify(expected.filter)||JSON.stringify(p.nat)!==JSON.stringify(expected.nat)||
        (expected.listenPort&&Number(wg('show',p.dev,'listen-port'))!==expected.listenPort)||
        !JSON.parse(ip('-j','-4','addr','show','dev',p.dev))[0].addr_info.some(a=>a.local+'/'+a.prefixlen===expected.address)||
        wg('show',p.dev,'allowed-ips').split('\n').map(line=>line.split(/[\s,]+/).join(' ')).sort().join()!==
          expected.peers.map(r=>[r.publicKey,...r.allowedIPs].join(' ')).sort().join())
      throw Error('WireGuard '+role.id+' settings differ');
    for (const row of expected.nat) ipt('-t','nat','-C','POSTROUTING',...row);
    rows.push(...expected.filter);
  }
  return rows;
}
function selftest() {
  if (fs.readlinkSync('/proc/self/ns/net')===fs.readlinkSync('/proc/1/ns/net')) throw Error('Isolated network namespace required');
  const temp=fs.mkdtempSync('/run/firewalla-wg.');
  try {
    for (const [chain,hook] of [['FIREWALLA_IN','INPUT'],['FIREWALLA_FWD','FORWARD']]) {
      ipt('-N',chain);
      ipt('-A',chain,'-j','DROP');
      ipt('-I',hook,'-j',chain);
    }
    ipt('-N','FIREWALLA_POLICY');
    const ctx={plan:{lan:'testlan',wan:'testwan',network:'10.10.0.0/24',gateway:'10.10.0.1'},ports:[],networks:[]};
    const peer={name:'test',ip:'10.189.0.2',publicKey:identity(temp+'/peer',true).publicKey,internet:true};
    const p=serverPlan(checkServer({...empty,enabled:true,peers:[peer]},ctx),ctx);
    const ops=engine(server,temp+'/state',identity(temp+'/key',true));
    ops.up(p);
    if (wg('show',p.dev,'peers')!==peer.publicKey) throw Error('WireGuard peer mismatch');
    for (const row of p.filter) ipt('-C',...row);
    ops.down();
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
}
if (require.main===module && process.argv[2]==='selftest') selftest();
module.exports={server,changeServer,checkServer,serverPlan,transaction,transition,handle,lifecycle,reserved,audit};
