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
function listener(wan,port) {
  return ['FIREWALLA_IN','-i',wan,'-p','udp','--dport',String(port),'-m','addrtype','--dst-type','LOCAL',
    '--limit-iface-in','-m','conntrack','--ctstate','NEW','-j','RETURN'];
}
function serverPlan(s,{plan:{lan,wan,gateway,network}},dev='fwgs0') {
  const tunnel=subnet(s.address);
  const filter=[listener(wan,s.listenPort)];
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
    if (peer.internet) nat.push(masq(peer.ip+'/32',wan,dev==='fwgs0'?'firewalla-wgs':'firewalla-ovpns'));
  }
  return {dev,address:s.address,listenPort:s.listenPort,filter,nat,
    peers:s.peers.map(p=>({publicKey:p.publicKey,allowedIPs:[p.ip+'/32']}))};
}
const server={id:'server',dev:'fwgs0',empty,change:changeServer,check:checkServer,plan:serverPlan};
const profile=require('../extension/vpnclient/wgProfile');
const {controller}=require('./standby');
const {_policyRuleArgs}=require('../firerouter/util/policy_rule');
const routeArgs=require('../firerouter/util/route_args');
const table=30790,bit='0x40000000',mark=bit+'/'+bit;
const defaults={revision:0,enabled:false,address:'',endpoint:'',port:51820,publicKey:'',allowedIPs:['0.0.0.0/0'],keepalive:20};
function network(value) {
  if (typeof value!=='string') return false;
  const [ip,bits,...extra]=value.split('/');
  return !extra.length&&isIPv4(ip)&&/^(0|[1-9]|[12]\d|3[0-2])$/.test(bits)&&
    new Address4(value).startAddress().correctForm()===ip;
}
function checkClient(s,ctx) {
  if (s.enabled&&ctx.clientBusy) throw Error('Disconnect OpenVPN first');
  if (!exact(s,Object.keys(defaults))||typeof s.enabled!=='boolean'||!Number.isSafeInteger(s.revision)||
      !endpoint(s.endpoint)||!port(s.port)||!keyOK(s.publicKey)||s.publicKey===ctx.publicKey||
      !(port(s.keepalive)||s.keepalive===0)) throw Error('Check remote host, UDP port, public key and keepalive');
  if (!isIPv4(s.address)||/^(0|127)\.|^169\.254\./.test(s.address)||Number(s.address.split('.')[0])>=224||
      ctx.networks.some(n=>overlap(s.address+'/32',n))||s.endpoint===s.address)
    throw Error('Use a unicast tunnel IP outside router networks');
  if (!Array.isArray(s.allowedIPs)||!s.allowedIPs.length||s.allowedIPs.length>16||
      s.allowedIPs.some((n,i)=>!network(n)||s.allowedIPs.slice(0,i).some(prev=>overlap(n,prev))))
    throw Error('Use 1–16 distinct, non-overlapping IPv4 network prefixes');
  if (ctx.pskPeer&&s.publicKey!==ctx.pskPeer) throw Error('Import a new profile to replace a preshared peer');
  return s;
}
function changeClient(old,input,ctx) {
  if (!exact(input,['revision','action','value'])||input.revision!==old.revision) throw Error('Refresh WireGuard');
  const {action,value}=input,s={...old,revision:old.revision+1};
  if (action==='key'&&value===true&&!ctx.publicKey&&!s.enabled) return s;
  if (action==='save'&&!s.enabled&&exact(value,['address','endpoint','port','publicKey','allowedIPs','keepalive']))
    Object.assign(s,value);
  else if (action==='enable'&&typeof value==='boolean') {
    s.enabled=value;
    if (!value) return s;
  } else throw Error('Disconnect before editing and provide only public settings');
  return checkClient(s,ctx);
}
function clientPlan(s,{plan:{lan,network}},dev='fwgc0') {
  const source=['-i',lan,'-s',network];
  const pair=['FIREWALLA_FWD',...source,'-o',dev,'-m','conntrack','--ctdir','ORIGINAL','--ctstate','NEW,ESTABLISHED'];
  return {dev,address:s.address+'/32',
    peers:[{publicKey:s.publicKey,endpoint:s.endpoint+':'+s.port,allowedIPs:s.allowedIPs,persistentKeepalive:s.keepalive}],
    filter:[[...pair,'-j','FIREWALLA_POLICY'],[...pair,'-j','ACCEPT'],
      ['FIREWALLA_FWD','-i',dev,'-o',lan,'-d',network,'-m','conntrack','--ctdir','REPLY','--ctstate','ESTABLISHED,RELATED','-j','ACCEPT']],
    nat:[masq(network,dev,dev==='fwgc0'?'firewalla-wgc':'firewalla-ovpnc')],
    // Leave the low WAN policy bits and both QoS masks alone. Replies to
    // inbound port forwards and VPN server peers must use their original path.
    mark:[...source,'-m','conntrack','--ctdir','ORIGINAL','-j','MARK','--set-xmark',mark],
    routes:{name:dev,lan,network,prefixes:s.allowedIPs}};
}
function layout({name,lan,network,prefixes}) {
  const rule=(lookup,priority)=>['rule',..._policyRuleArgs(network,lan,lookup,priority,mark)];
  return [...prefixes.map(prefix=>['route',...routeArgs(prefix,null,name,table).slice(4),'proto','197']),
    [...rule('main',table-1),'suppress_prefixlength','0'],rule(table,table)];
}
function parseProfile(text) {
  // Only a declarative subset of wg-quick is accepted. Never run profile hooks.
  let section='';
  const seen=new Set();
  const lines=text.split('\n').map(l=>l.split('#')[0].trim()).filter(Boolean);
  for (const line of lines) {
    const name=line.toLowerCase();
    if (name==='[interface]'&&!section||name==='[peer]'&&section==='[interface]') { section=name; continue; }
    const key=name.split('=')[0].trim();
    const fields=section==='[interface]'?['address','privatekey','dns','mtu']:['publickey','endpoint','allowedips','presharedkey','persistentkeepalive'];
    if (!section||!fields.includes(key)||seen.has(key)||!/=.+/.test(line)) throw Error('Unsupported or duplicate directive');
    seen.add(key);
  }
  const {addresses,privateKey,peers}=profile.convertPlainTextToJson(lines.join('\n'));
  const peer=peers[0];
  if (!keyOK(privateKey)||peers.length!==1||addresses.length!==1||
      !/^[\d.]+(\/([1-9]|[12]\d|3[0-2]))?$/.test(addresses[0])||
      !/^[^:]+:\d+$/.test(peer.endpoint)||!/^\d+$/.test(peer.persistentKeepalive)||
      (peer.presharedKey!==undefined&&!keyOK(peer.presharedKey))) throw Error('Expected a single IPv4 profile');
  const [host,udp]=peer.endpoint.split(':');
  return {privateKey,presharedKey:peer.presharedKey,value:{address:addresses[0].split('/')[0],publicKey:peer.publicKey,
    endpoint:host,port:Number(udp),allowedIPs:peer.allowedIPs,keepalive:Number(peer.persistentKeepalive)}};
}
const client={id:'client',dev:'fwgc0',empty:defaults,change:changeClient,check:checkClient,plan:clientPlan};
const siteDefaults={revision:0,enabled:false,remote:'',listenPort:51822,endpoint:'',port:51822,publicKey:''};
function privateLan(n) {
  return network(n)&&Number(n.split('/')[1])<=30&&
    ['10.0.0.0/8','172.16.0.0/12','192.168.0.0/16'].some(prefix=>new Address4(n).isInSubnet(new Address4(prefix)));
}
function checkSite(s,ctx) {
  if (!exact(s,Object.keys(siteDefaults))||typeof s.enabled!=='boolean'||!Number.isSafeInteger(s.revision)||
      !keyOK(s.publicKey)||s.publicKey===ctx.publicKey||!port(s.port)||!port(s.listenPort)||s.listenPort<1024||
      s.endpoint!==''&&!endpoint(s.endpoint)) throw Error('Check peer public key, host and UDP ports');
  if (!privateLan(s.remote)||ctx.networks.some(n=>overlap(s.remote,n))||
      isIPv4(s.endpoint)&&overlap(s.remote,s.endpoint+'/32'))
    throw Error('Use a distinct private IPv4 network outside local routes and the peer endpoint');
  if (ctx.ports.includes(s.listenPort)) throw Error('UDP port already in use');
  return s;
}
function changeSite(old,input,ctx) {
  if (!exact(input,['revision','action','value'])||input.revision!==old.revision) throw Error('Refresh site settings');
  const {action,value}=input,s={...old,revision:old.revision+1};
  if (action==='key'&&value===true&&!ctx.publicKey&&!s.enabled) return s;
  if (action==='enable'&&typeof value==='boolean') {
    s.enabled=value;
    if (!value) return s;
  } else if (action==='save'&&!s.enabled&&exact(value,['remote','listenPort','endpoint','port','publicKey']))
    Object.assign(s,value);
  else throw Error('Disconnect before editing and use only public settings');
  return checkSite(s,ctx);
}
function sitePlan(s,{plan:{lan,wan,network,gateway}}) {
  const dev=site.dev;
  const filter=[listener(wan,s.listenPort)];
  for (const [from,to,src,dst] of [[lan,dev,network,s.remote],[dev,lan,s.remote,network]]) {
    const pair=['FIREWALLA_FWD','-i',from,'-o',to,'-s',src,'-d',dst,'-m','conntrack','--ctdir'];
    const original=[...pair,'ORIGINAL','--ctstate','NEW,ESTABLISHED','-j'];
    filter.push([...original,'FIREWALLA_POLICY'],[...original,'ACCEPT'],
      [...pair,'REPLY','--ctstate','ESTABLISHED,RELATED','-j','ACCEPT']);
  }
  return {dev,listenPort:s.listenPort,filter,nat:[],
    source:gateway,route:[...routeArgs(s.remote,null,dev,'main').slice(1),'src',gateway,'proto','197'],
    peers:[{publicKey:s.publicKey,allowedIPs:[s.remote],endpoint:s.endpoint?s.endpoint+':'+s.port:undefined,
      persistentKeepalive:s.endpoint?25:0}]};
}
const site={id:'site',dev:'fwsite0',empty:siteDefaults,change:changeSite,check:checkSite,plan:sitePlan};
const roles=[server,client,site];

// Independent of the link so startup failure cannot send site packets to WAN.
const siteTable='firewalla_site',siteOwner=runtime+'site-owner';
function siteGuard(s) {
  if (!s?.enabled) return null;
  if (!privateLan(s.remote)) throw Error('Invalid site network');
  const target='ip '+siteTable;
  return ['create table '+target,
    'add chain '+target+' protect { type filter hook forward priority -11; policy accept; }',
    'add rule '+target+' protect ip daddr '+s.remote+' oifname != "'+site.dev+'" drop',''].join('\n');
}
function protectSite(s=read(paths(site).file,null)) {
  const {classifier,nft}=require('./policy-routing');
  classifier(siteTable,siteOwner,nft)(siteGuard(s));
}
function checkSiteRoute(p) {
  const routes=JSON.parse(ip('-j','-4','route','show','table','main','dev',p.dev));
  if (routes.length!==1||routes[0].dst!==p.peers[0].allowedIPs[0]||routes[0].gateway||
      routes[0].prefsrc!==p.source) throw Error('Site route changed');
}

function context(role) {
  const plan=render(read(root+'network.json'));
  const networks=[require('./hardening').management(read(root+'hardening.json').connection).client+'/32',...links().map(l=>l.network),...routing.routes().filter(r=>r.dev!==role.dev).map(r=>r.dst),
    ...read(root+'addressing.json',{routes:[]}).routes.map(r=>r.dst)].filter(n=>n&&n!=='default'&&n!=='0.0.0.0/0');
  const wgServer=read(root+'wg-server.json'),wgClient=read(root+'wg-client.json');
  if (role!==server&&wgServer?.enabled) networks.push(subnet(wgServer.address).network);
  if (role!==client&&wgClient?.enabled) networks.push(wgClient.address+'/32');
  const ports=read(root+'nat.json',{items:[]}).items.filter(r=>r.protocol==='udp').map(r=>r.dport);
  const other=read(paths(site).file);
  if (role!==site&&other?.enabled) { networks.push(other.remote); ports.push(other.listenPort); }
  if (role===site&&wgServer?.enabled) ports.push(wgServer.listenPort);
  if (roles.includes(role)) {
    const ovpn=read(root+'openvpn.json');
    if (ovpn?.server.enabled) {
      networks.push(subnet(ovpn.server.address).network);
      ports.push(ovpn.server.listenPort);
    }
    const activeClient=read('/run/firewalla-openvpn-client/active');
    if (activeClient?.ip) networks.push(activeClient.ip+'/32');
    if (role===client&&ovpn?.client.enabled) return {plan,networks,ports,clientBusy:true};
  } else {
    if (wgServer?.enabled) ports.push(wgServer.listenPort);
  }
  return {plan,networks,ports};
}
function reserved(port) {
  return [server,site].some(role=>{
    const s=read(paths(role).file);
    return s?.enabled&&s.listenPort===port;
  });
}
function identity(path,create=false) {
  if (!fs.existsSync(path)) {
    if (!create) return null;
    fs.writeFileSync(path,wg('genkey')+'\n',{mode:0o600,flag:'wx',flush:true});
  }
  const st=fs.lstatSync(path);
  if (st.uid!==0||!st.isFile()||(st.mode&0o077)) throw Error('Unsafe WireGuard key permissions');
  const [privateKey,presharedKey,pskPeer,...extra]=fs.readFileSync(path,'utf8').trim().split('\n');
  if (extra.length||(presharedKey!==undefined||pskPeer!==undefined)&&(!keyOK(presharedKey)||!keyOK(pskPeer)))
    throw Error('Invalid preshared key');
  if (!keyOK(privateKey)) throw Error('Invalid WireGuard identity');
  const publicKey=run('/usr/bin/wg',['pubkey'],privateKey+'\n');
  return {privateKey,publicKey,presharedKey,pskPeer};
}
// The Ubuntu wg profile reads configs here. The installer and services mount
// their own tmpfs over this directory, leaving host profiles untouched.
const configDir='/etc/wireguard';
function configure(p,identity,apply=wg,base=configDir) {
  // Never use argv or the journal for private material.
  const body=encode({privateKey:identity.privateKey,listenPort:p.listenPort},
    p.peers.map(peer=>peer.publicKey===identity.pskPeer?{...peer,presharedKey:identity.presharedKey}:peer));
  const folder=fs.mkdtempSync(base+'/firewalla-'),path=folder+'/tunnel.conf';
  try {
    fs.writeFileSync(path,body,{mode:0o600,flag:'wx'});
    apply('setconf',p.dev,path);
  } catch(err) {
    // wg can echo a complete rejected line, including key material.
    const stderr=String(err.stderr||'');
    const reason=['Permission denied','Operation not permitted','Address already in use',
      'No such device','Invalid argument','Configuration parsing error','Invalid configuration',
      'Unable to resolve address','Unable to modify interface'].find(msg=>stderr.includes(msg))||
      (['EACCES','EROFS','ENOSPC','ENOENT','ETIMEDOUT'].includes(err.code)?err.code:'exit '+(err.status??'unknown'));
    throw Error('WireGuard setconf failed on '+p.dev+' ('+reason+')');
  } finally { fs.rmSync(folder,{recursive:true,force:true}); }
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
  const mark=on=>{if (p.mark) ipt('-t','mangle',on?'-A':'-D','PREROUTING',...p.mark);};
  nat(add);
  try {
    mark(add);
    try { filter(); } catch(err) { mark(!add); throw err; }
  } catch(err) { nat(!add); throw err; }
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
  const policy=role===client?controller((...args)=>ip('-4',...args),path+'.routes',layout,table):null;
  function down() {
    const p=read(path);
    if (!p) return;
    const exists=owned(p);
    policy?.reset();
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
      configure(p,keys);
      // Replies arrive on the tunnel even though the main default is WAN.
      if (role===client) fs.writeFileSync('/proc/sys/net/ipv4/conf/fwgc0/rp_filter','2\n');
      if (p.address) ip('address','add',p.address,'dev',p.dev);
      ip('link','set','dev',p.dev,'mtu',String(mtu));
      rules(p,true);
      p.installed=true;
      write(path,p);
      ip('link','set','dev',p.dev,'up');
      if (p.route) { ip(...p.route); checkSiteRoute(p); }
      policy?.route(p.routes);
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
  const ctx=context(role),current=identity(secret);
  ctx.publicKey=current?.publicKey;
  ctx.pskPeer=current?.pskPeer;
  if (input==='list') {
    const running=!!old&&owned(old);
    const transfers=running?stats(role.dev):{};
    const recent=role!==server&&running&&profile.recent(old.peers[0],transfers[s.publicKey]?.last);
    return {settings:s,publicKey:ctx.publicKey,lan:ctx.plan.network,dns:ctx.plan.gateway,
      running,recent,stats:transfers};
  }
  if (fs.existsSync(root+'safeguard-checkpoint')) throw Error('Network trial pending');
  let next;
  try { next=role.change(s,input,ctx); }
  catch(err) { return {error:err.message}; }
  if (role===client&&next.enabled) require('./vpn-routing').sync();
  const keys=current||identity(secret,!s.enabled&&(!s.revision||input.action==='key'||role===server&&!s.peers.length));
  if (next.enabled&&!keys) throw Error('Missing key');
  if (role===site&&next.enabled) protectSite(next);
  try {
    transition(old,next.enabled?role.plan(next,ctx):null,engine(role,journal,keys),()=>write(file,next));
  } finally {
    if (role===site) protectSite();
  }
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
      ctx.pskPeer=keys.pskPeer;
      role.check(s,ctx);
      engine(role,journal,keys).up(role.plan(s,ctx));
    } catch(err) { console.error('WireGuard '+role.id+': '+err.message); }
  }
}
function auditRoutes({name,lan,network,prefixes}) {
  const rules=ip('-4','rule','show').split('\n').map(l=>l.trim().replace(/\s+/g,' '));
  for (const [prio,target] of [[table-1,'main suppress_prefixlength 0'],[table,String(table)]]) {
    const rows=rules.filter(l=>l.startsWith(prio+': '));
    if (rows.length!==1||!['from '+network,'iif '+lan,'fwmark '+mark,'lookup '+target].every(t=>(' '+rows[0]+' ').includes(' '+t+' ')))
      throw Error('WireGuard policy routing changed');
  }
  const routes=JSON.parse(ip('-j','-4','route','show','table',String(table)));
  if (routes.length!==prefixes.length||prefixes.some(n=>!routes.some(r=>r.dev===name&&!r.gateway&&
      r.dst===(n==='0.0.0.0/0'?'default':n.replace(/\/32$/,''))))) throw Error('WireGuard destination routes changed');
}
function audit() {
  const rows=[];
  for (const role of roles) {
    const {file,secret,journal}=paths(role);
    const s=read(file),p=read(journal);
    if (!p&&!s?.enabled) continue;
    const ctx=context(role),{publicKey,pskPeer}=identity(secret)||{};
    if (!s?.enabled||!p?.installed||!owned(p)||wg('show',role.dev,'public-key')!==publicKey)
      throw Error('WireGuard '+role.id+' inactive or replaced');
    role.check(s,{...ctx,publicKey,pskPeer});
    const expected=role.plan(s,ctx);
    if (JSON.stringify(p.filter)!==JSON.stringify(expected.filter)||JSON.stringify(p.nat)!==JSON.stringify(expected.nat)||
        (expected.listenPort&&Number(wg('show',p.dev,'listen-port'))!==expected.listenPort)||
        expected.address&&!JSON.parse(ip('-j','-4','addr','show','dev',p.dev))[0].addr_info.some(a=>a.local+'/'+a.prefixlen===expected.address)||
        wg('show',p.dev,'allowed-ips').split('\n').map(line=>line.split(/[\s,]+/).sort().join(' ')).sort().join()!==
          expected.peers.map(r=>[r.publicKey,...r.allowedIPs].sort().join(' ')).sort().join())
      throw Error('WireGuard '+role.id+' settings differ');
    for (const row of expected.nat) ipt('-t','nat','-C','POSTROUTING',...row);
    if (expected.route) {
      checkSiteRoute(expected);
      const guard=require('./policy-routing').nft(['-n','list','chain','ip',siteTable,'protect']);
      if (!fs.existsSync(siteOwner)||!guard.includes('ip daddr '+s.remote+' oifname != "'+site.dev+'" drop'))
        throw Error('Site protection missing');
    }
    if (expected.mark) {
      ipt('-t','mangle','-C','PREROUTING',...expected.mark);
      auditRoutes(expected.routes);
    }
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
    ipt('-I','FIREWALLA_IN','-i','lo','-j','RETURN');
    ip('link','set','lo','up');
    const ctx={plan:{lan:'testlan',wan:'testwan',network:'10.10.0.0/24',gateway:'10.10.0.1'},ports:[],networks:[]};
    require('./vpn-routing').selftest(ctx.plan);
    const serverKey=identity(temp+'/key',true),clientKey=identity(temp+'/client-key',true);
    const peer={name:'test',ip:'10.189.0.2',publicKey:clientKey.publicKey,internet:true};
    const p=serverPlan(checkServer({...empty,enabled:true,peers:[peer]},ctx),ctx);
    const ops=engine(server,temp+'/state',serverKey);
    ops.up(p);
    if (wg('show',p.dev,'peers')!==peer.publicKey) throw Error('WireGuard peer mismatch');
    for (const row of p.filter) ipt('-C',...row);
    ip('link','add','testlan','type','dummy');
    ip('link','set','testlan','up');
    const c=engine(client,temp+'/client-state',clientKey);
    function handshake(dev) {
      const deadline=Date.now()+8000;
      while (!stats(dev)[serverKey.publicKey]?.last) {
        if (Date.now()>=deadline) throw Error('Isolated WireGuard handshake timed out');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,100);
      }
    }
    const settings={...defaults,enabled:true,address:peer.ip,publicKey:serverKey.publicKey,endpoint:'127.0.0.1',keepalive:1};
    for (const allowedIPs of [['0.0.0.0/0'],['192.0.2.0/24','198.51.100.1/32']]) {
      const plan=clientPlan(checkClient({...settings,allowedIPs},ctx),ctx);
      c.up(plan);
      auditRoutes(plan.routes);
      handshake(plan.dev);
      for (const row of plan.filter) ipt('-C',...row);
      c.down();
    }
    ip('address','add',ctx.plan.gateway+'/24','dev','testlan');
    const pair=engine(site,temp+'/site',clientKey);
    const remote=checkSite({...siteDefaults,enabled:true,remote:'10.191.0.0/24',
      endpoint:'127.0.0.1',port:p.listenPort,publicKey:serverKey.publicKey},ctx);
    const guard=require('./policy-routing').classifier(siteTable,temp+'/owner');
    guard(siteGuard(remote));
    const linkPlan=sitePlan(remote,ctx);
    pair.up(linkPlan);
    handshake(linkPlan.dev);
    for (const row of linkPlan.filter) ipt('-C',...row);
    pair.down();
    ops.down();
    guard(null);
    routing.guards();
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
}
function importClient(path) {
  require('./lan-web').profile();
  const {file,secret,journal}=paths(client);
  const s=read(file,defaults);
  if (s.enabled||fs.existsSync(journal)||fs.existsSync(root+'safeguard-checkpoint')) throw Error('Disconnect before importing');
  const st=fs.lstatSync(path);
  if (!st.isFile()||st.uid!==0||(st.mode&0o077)||st.size>16384) throw Error('Use a root-only profile');
  const {privateKey,presharedKey,value}=parseProfile(fs.readFileSync(path,'utf8'));
  const ctx=context(client);
  ctx.publicKey=run('/usr/bin/wg',['pubkey'],privateKey+'\n');
  const next=changeClient(s,{revision:s.revision,action:'save',value},ctx);
  const old=identity(secret);
  const previous=old&&fs.readFileSync(secret);
  save(secret,privateKey+'\n'+(presharedKey?presharedKey+'\n'+value.publicKey+'\n':''));
  try { write(file,next); }
  catch(err) {
    if (previous) save(secret,previous);
    else fs.unlinkSync(secret);
    throw err;
  }
}
// The CLI self-test loads vpn-routing, which needs our mark and client interface.
module.exports={site,siteGuard,protectSite,bit,configure,configDir,context,network,overlap,endpoint,rules,ip,ipt,table,auditRoutes,client,changeClient,checkClient,clientPlan,layout,parseProfile,server,changeServer,checkServer,serverPlan,transaction,transition,handle,lifecycle,reserved,audit};

if (require.main===module&&process.argv[2]==='import-client') {
  try {
    if (process.getuid()!==0||process.argv.length!==4) throw Error();
    if (process.env.FIREWALLA_IMPORT_LOCK!=='1') {
      execFileSync('/usr/bin/flock',['-w','5','/run/firewalla-policy.lock',process.execPath,'--no-addons',__filename,'import-client',process.argv[3]],
        {env:{...process.env,FIREWALLA_IMPORT_LOCK:'1'},stdio:'pipe'});
      console.log('Client imported and disconnected. Review settings in WireGuard.');
    } else importClient(process.argv[3]);
  } catch {
    console.error('Import failed. Disconnect the client and check file permissions and single-peer IPv4 settings.');
    process.exitCode=1;
  }
}
if (require.main===module && process.argv[2]==='selftest') selftest();
