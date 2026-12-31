'use strict';

const fs=require('node:fs');
const {randomBytes,X509Certificate,createPrivateKey}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {isIPv4}=require('node:net');
const {exact,save}=require('./addressing');
const {subnet}=require('../firerouter/core/ubuntu');
const vpn=require('./wireguard');
const parser=require('../extension/vpnclient/OvpnConfig');
const {controller}=require('./standby');
const root='/etc/firewalla/',file=root+'openvpn.json',keys=root+'openvpn/';
const roles=['server','client'],dev={server:'tun_fwvpn',client:'tun_fwclient'};
const unit=role=>'firewalla-openvpn@'+role+'.service';
const dir=role=>'/run/firewalla-openvpn-'+role+'/';
const read=p=>fs.readFileSync(p,'utf8');
const json=(p,fallback)=>fs.existsSync(p)?JSON.parse(read(p)):fallback;
const run=(cmd,args,input)=>execFileSync(cmd,args,{encoding:'utf8',stdio:'pipe',timeout:15000,input});
const service=(role,action)=>run('/usr/bin/systemctl',[action,unit(role)]);
const empty={revision:0,server:{enabled:false,address:'10.190.0.1/24',listenPort:1194,endpoint:'',internet:false,peers:[]},
  client:{enabled:false,remote:'',allowedIPs:['0.0.0.0/0']}};
const state=()=>json(file,empty);
const reserved=port=>state().server.enabled&&state().server.listenPort===port;
function context(role) {
  const ctx=vpn.context({dev:dev[role]});
  if (role==='server') {
    const active=json(dir('client')+'active');
    if (active?.ip) ctx.networks.push(active.ip+'/32');
  } else {
    const server=state().server;
    if (server.enabled) ctx.networks.push(subnet(server.address).network);
  }
  return ctx;
}
const fail=msg=>{throw Error(msg);};
function validateServer(s,ctx) {
  if (!exact(s,Object.keys(empty.server))||typeof s.enabled!=='boolean'||typeof s.internet!=='boolean'||
      typeof s.address!=='string'||!s.address.endsWith('.1/24')||!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s.address)||
      !vpn.endpoint(s.endpoint)||!Number.isInteger(s.listenPort)||s.listenPort<1024||s.listenPort>65535||
      ctx.ports.includes(s.listenPort)) fail('Use a private .1/24, public endpoint and free UDP port 1024–65535');
  const local=subnet(s.address);
  if (ctx.networks.some(n=>vpn.overlap(n,local.network))) fail('Server network overlaps a router route');
  if (!Array.isArray(s.peers)||s.peers.length>64||(s.enabled&&!s.peers.length)) fail('Issue a profile first (64 maximum)');
  const used=new Set([local.ip]);
  for (const p of s.peers) {
    if (!exact(p,['name','cn','ip'])||typeof p.name!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(p.name)||
        !/^fw-[a-f0-9]{32}$/.test(p.cn)||!local.usable(p.ip)||[p.ip,p.cn,p.name].some(x=>used.has(x)))
      fail('Invalid or duplicate peer');
    for (const x of [p.ip,p.cn,p.name]) used.add(x);
  }
}
function validateClient(s,busy) {
  if (busy&&s.enabled) fail('Disconnect the WireGuard client first');
  if (!exact(s,Object.keys(empty.client))||typeof s.enabled!=='boolean'||(s.enabled&&!s.remote)||
      !Array.isArray(s.allowedIPs)||!s.allowedIPs.length||s.allowedIPs.length>16||
      s.allowedIPs.some((n,i)=>!vpn.network(n)||s.allowedIPs.slice(0,i).some(x=>vpn.overlap(x,n))))
    fail('Import a profile and use up to 16 non-overlapping IPv4 networks');
}
function change(old,input,ctx,busy) {
  if (!exact(input,['revision','role','action','value'])||input.revision!==old.revision||!roles.includes(input.role))
    fail('Refresh OpenVPN');
  const {role,action,value}=input,next=structuredClone(old),s=next[role];
  next.revision++;
  if (action==='enable'&&typeof value==='boolean') {
    s.enabled=value;
    if (!value) return next;
  } else if (action==='revoke'&&role==='server'&&s.peers.some(p=>p.cn===value)) {
    s.peers=s.peers.filter(p=>p.cn!==value);
    if (!s.peers.length) s.enabled=false;
    return next;
  } else if (action==='save'&&!s.enabled&&exact(value,role==='server'?['address','listenPort','endpoint','internet']:['allowedIPs'])) {
    if (role==='server'&&s.peers.length&&['address','listenPort','endpoint'].some(k=>s[k]!==value[k]))
      fail('Revoke existing profiles before changing the address or endpoint');
    Object.assign(s,value);
  } else fail('Disconnect before editing. Use Ubuntu for private profiles.');
  if (role==='server') validateServer(s,ctx);
  else validateClient(s,busy);
  return next;
}

// Only serialize known data. Never execute a provider file or use its paths.
function parseProfile(text) {
  const parsed=parser.parse(text);
  const {entries,removed}=parser.filterUnsafe(parsed.entries);
  if (parsed.errors.length||removed.length||!parser.roundTrips(entries,parser.serialize(entries)))
    fail('Unsafe OpenVPN profile');
  const inline=new Map(),options=new Map();
  const discard=new Set('client tls-client nobind persist-key persist-tun resolv-retry mute mute-replay-warnings verb explicit-exit-notify redirect-gateway route route-nopull dhcp-option auth-nocache remote-random fast-io tun-mtu mssfix pull tls-version-min reneg-sec'.split(' '));
  for (const e of entries) {
    if (e.kind==='inline'&&['ca','cert','key','tls-auth','tls-crypt','auth-user-pass'].includes(e.name)&&!inline.has(e.name))
      inline.set(e.name,e);
    else if (e.kind==='option'&&discard.has(e.name)) continue;
    else if (e.kind==='option'&&['dev','proto','remote','remote-cert-tls','key-direction','auth','cipher','data-ciphers','verify-x509-name','auth-user-pass'].includes(e.name)&&!options.has(e.name))
      options.set(e.name,e.args);
    else fail('Unsupported or duplicate OpenVPN option');
  }
  const [host,port,transport,...extra]=options.get('remote')||[];
  const proto=transport||options.get('proto')?.[0]||'udp';
  if (!vpn.endpoint(host)||!/^[1-9]\d{0,4}$/.test(port)||+port>65535||extra.length||
      !['udp','udp4','tcp','tcp-client','tcp4-client'].includes(proto)||
      !/^tun\d*$/.test((options.get('dev')||['tun']).join(' '))||
      (options.get('remote-cert-tls')||['server']).join(' ')!=='server'||
      !inline.has('ca')||inline.has('cert')!==inline.has('key')||(!inline.has('cert')&&!inline.has('auth-user-pass'))||
      (options.has('auth-user-pass')&&(!inline.has('auth-user-pass')||options.get('auth-user-pass').length))||
      (inline.has('tls-auth')&&inline.has('tls-crypt'))) fail('Expected one TUN remote with inline credentials');
  const block=k=>inline.get(k).body.join('\n');
  new X509Certificate(block('ca'));
  if (inline.has('key')&&!new X509Certificate(block('cert')).checkPrivateKey(createPrivateKey({key:block('key'),passphrase:''})))
    fail('Client certificate mismatch');
  if (inline.has('auth-user-pass')&&(inline.get('auth-user-pass').body.length!==2||inline.get('auth-user-pass').body.some(s=>!s)))
    fail('Expected inline username and password');
  const lines=['client','nobind','remote-cert-tls server','auth-nocache','remote '+host+' '+port,
    'proto '+(proto.startsWith('tcp')?'tcp4-client':'udp4')];
  const patterns={'key-direction':/^[01]$/,auth:/^SHA(256|384|512)$/,cipher:/^AES-(128|256)-GCM$/,
    'data-ciphers':/^(AES-(128|256)-GCM|CHACHA20-POLY1305)(:(AES-(128|256)-GCM|CHACHA20-POLY1305))*$/,
    'verify-x509-name':/^[a-z0-9_.-]+ name$/i};
  for (const [k,re] of Object.entries(patterns)) if (options.has(k)) {
    const v=options.get(k).join(' ');
    if (!re.test(v)) fail('Unsupported TLS or cipher option');
    lines.push(k+' '+v);
  }
  return {remote:host+':'+port,body:lines.join('\n')+'\n'+parser.serialize([...inline.values()])};
}

const template=name=>read(__dirname+'/../vpn/'+name+'.txt').split(/\r?\n/);
function exportProfile(server,material) {
  const lines=template('Default').filter(l=>/^(client$|dev |proto |remote |resolv-retry |nobind$|persist-|remote-cert-tls |verb |mute )/.test(l))
    .map(l=>l.replace('PROTO','udp4').replace('PUBLIC_IP',server.endpoint).replace('EXTERNAL_PORT',String(server.listenPort)));
  lines.push('tls-version-min 1.2','verify-x509-name firewalla-server name');
  for (const k of ['ca','cert','key','tls-crypt']) lines.push('<'+k+'>',material[k].trim(),'</'+k+'>');
  return lines.join('\n')+'\n';
}
function certificate(path,cn,purpose,ca) {
  const ssl=(...args)=>run(process.platform==='darwin'?'openssl':'/usr/bin/openssl',args);
  const request=['req','-new','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-subj','/CN='+cn,'-keyout',path+'.key'];
  if (!ca) {
    ssl(...request,'-x509','-days','3650','-addext','basicConstraints=critical,CA:TRUE,pathlen:0',
      '-addext','keyUsage=critical,keyCertSign,cRLSign','-out',path+'.crt');
    return;
  }
  ssl(...request,'-out',path+'.csr');
  save(path+'.ext','basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage='+purpose+'\n');
  ssl('x509','-req','-in',path+'.csr','-CA',ca+'.crt','-CAkey',ca+'.key','-set_serial','0x'+randomBytes(16).toString('hex'),
    '-days','825','-extfile',path+'.ext','-out',path+'.crt');
}
function issue(name) {
  const next=state(),s=next.server,ctx=context('server');
  if (s.enabled) fail('Stop server first');
  const prefix=s.address.split('.').slice(0,3).join('.')+'.';
  const ip=Array.from({length:65},(_,i)=>prefix+(i+2)).find(a=>!s.peers.some(p=>p.ip===a));
  const cn='fw-'+randomBytes(16).toString('hex');
  s.peers.push({name,ip,cn});
  validateServer(s,ctx);
  const tmp=fs.mkdtempSync(root+'.ovpn-');
  try {
    if (!fs.existsSync(keys+'pki')) {
      if (s.peers.length!==1) fail('Missing server identity');
      fs.mkdirSync(tmp+'/pki',{mode:0o700});
      certificate(tmp+'/pki/ca','Firewalla-CA');
      certificate(tmp+'/pki/server','firewalla-server','serverAuth',tmp+'/pki/ca');
      run('/usr/sbin/openvpn',['--genkey','secret',tmp+'/pki/tls.key']);
      fs.renameSync(tmp+'/pki',keys+'pki');
    }
    certificate(tmp+'/peer',cn,'clientAuth',keys+'pki/ca');
    const body=exportProfile(s,{ca:read(keys+'pki/ca.crt'),cert:read(tmp+'/peer.crt'),key:read(tmp+'/peer.key'),
      'tls-crypt':read(keys+'pki/tls.key')});
    parseProfile(body);
    const output='/root/'+name+'.ovpn';
    fs.writeFileSync(output,body,{flag:'wx',mode:0o600,flush:true});
    next.revision++;
    try { save(file,JSON.stringify(next)); } catch(err) {fs.unlinkSync(output);throw err;}
    console.log('Created '+output+' for '+ip);
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
}
function importClient(path) {
  const next=state();
  if (next.client.enabled) fail('Disconnect first');
  const stat=fs.lstatSync(path);
  if (!stat.isFile()||stat.uid!==0||(stat.mode&0o077)||stat.size>131072) fail('Use a root-owned 0600 profile');
  const {remote,body}=parseProfile(read(path));
  const dest=keys+'client.ovpn',prior=fs.existsSync(dest)?read(dest):null;
  next.revision++;
  next.client={...empty.client,remote};
  save(dest,body);
  try { save(file,JSON.stringify(next)); }
  catch(err) { if (prior) save(dest,prior);else fs.unlinkSync(dest);throw err; }
  console.log('Profile imported. Review destinations before connecting.');
}
function serverConfig(s,plan,path,pki=keys+'pki/') {
  const local=subnet(s.address);
  const lines=template('server_config').filter(l=>/^(dev |proto |port |multihome$|keepalive |persist-|verb |push "dhcp-option DNS MY_DNS")/.test(l))
    .map(l=>l.replace('PROTO','udp4').replace('LOCAL_PORT',String(s.listenPort)).replace('MY_DNS',plan.gateway));
  lines.push('topology subnet','server '+local.start+' '+local.mask+' nopool','dh none','remote-cert-tls client',
    'ca '+pki+'ca.crt','cert '+pki+'server.crt','key '+pki+'server.key','tls-crypt '+pki+'tls.key',
    'client-config-dir '+path+'ccd','ccd-exclusive','verify-client-cert require',
    'push "route '+plan.network.split('/')[0]+' '+subnet(plan.gateway+'/'+plan.network.split('/')[1]).mask+'"');
  if (s.internet) lines.push('push "redirect-gateway def1"');
  return lines.join('\n')+'\n';
}
function busy() { return json(root+'wg-client.json',{}).enabled; }
function prepare(role) {
  const path=dir(role),s=state()[role],ctx=context(role);
  if (!s.enabled||!fs.existsSync(root+'confirmed')||fs.existsSync(root+'safeguard-checkpoint')) fail('Role not enabled');
  if (JSON.parse(vpn.ip('-j','link')).some(l=>l.ifname===dev[role])) fail('Tunnel already exists');
  let body;
  if (role==='server') {
    validateServer(s,ctx);
    fs.mkdirSync(path+'ccd',{mode:0o700});
    for (const p of s.peers) save(path+'ccd/'+p.cn,'ifconfig-push '+p.ip+' 255.255.255.0\n');
    body=serverConfig(s,ctx.plan,path);
  } else {
    validateClient(s,busy());
    require('./vpn-routing').audit();
    const profile=parseProfile(read(keys+'client.ovpn'));
    if (s.remote!==profile.remote) fail('Profile changed');
    body=profile.body+'dev '+dev.client+'\npersist-key\npersist-tun\nroute-nopull\npull-filter ignore "setenv"\npull-filter ignore "ifconfig-ipv6"\n';
  }
  // Only this fixed local hook may install addresses and policy routes.
  save(path+'tunnel.conf',body+[
    'dev-type tun','disable-dco','tls-version-min 1.2','allow-compression no','route-noexec','ifconfig-noexec',
    'script-security 2','up "/usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin NODE_PATH=/opt/firewalla/firerouter/node_modules /opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/openvpn.js up '+role+'"',
    'status '+path+'status 10','status-version 3',''].join('\n'));
}
function planFor(role,s,ctx) {
  const p=role==='server'?vpn.serverPlan({...s,peers:s.peers.map(p=>({...p,internet:s.internet}))},ctx,dev.server):
    vpn.clientPlan(s,ctx,dev.client);
  return {filter:p.filter,nat:p.nat,mark:p.mark,routes:p.routes};
}
function routing(role) {
  return controller((...args)=>vpn.ip('-4',...args),dir(role)+'routes',vpn.layout,vpn.table);
}
function up(role) {
  const ctx=context(role),s=state()[role],name=dev[role],ip=process.argv[7];
  if (process.argv[4]!==name||!isIPv4(ip)||!s.enabled||fs.existsSync(dir(role)+'active')) fail('Unexpected tunnel');
  if (role==='server') {
    validateServer(s,ctx);
    if (ip+'/24'!==s.address) fail('Unexpected server address');
  } else {
    validateClient(s,busy());
    if (/^(0|127)\.|^169\.254\./.test(ip)||Number(ip.split('.')[0])>=224||
        ctx.networks.some(n=>vpn.overlap(ip+'/32',n))) fail('Unsafe tunnel address');
    fs.writeFileSync('/proc/sys/net/ipv4/conf/'+name+'/rp_filter','2\n');
  }
  require('./routed-lan').guards();
  const p=planFor(role,s,ctx);
  vpn.ip('address','add',role==='server'?s.address:ip+'/32','dev',name);
  vpn.ip('link','set',name,'up');
  vpn.rules(p,true);
  try {
    save(dir(role)+'active',JSON.stringify({ip,p}));
    if (p.routes) routing(role).route(p.routes);
  } catch(err) {
    if (!fs.existsSync(dir(role)+'active')) vpn.rules(p,false);
    throw err;
  }
}
function down(role) {
  const path=dir(role)+'active',active=json(path);
  if (role==='client') routing(role).reset();
  if (active) {vpn.rules(active.p,false);fs.unlinkSync(path);}
}

function boot() {
  try {
    if (fs.existsSync(root+'safeguard-checkpoint')) return;
    for (const role of roles) if (state()[role].enabled)
      run('/usr/bin/systemctl',['--no-block','start',unit(role)]);
  } catch {console.error('Check OpenVPN startup in the service journal');}
}
function audit() {
  const rows=[],config=state();
  for (const role of roles) {
    const s=config[role],active=json(dir(role)+'active');
    if (!s.enabled&&!active) continue;
    if (!s.enabled||!active) fail('OpenVPN '+role+' configuration differs from runtime');
    service(role,'is-active');
    if (role==='server') validateServer(s,context(role));
    else validateClient(s,busy());
    const p=planFor(role,s,context(role));
    if (JSON.stringify(active.p)!==JSON.stringify(p)||
        !JSON.parse(vpn.ip('-j','-4','addr','show','dev',dev[role]))[0]?.addr_info.some(a=>a.local===active.ip))
      fail('OpenVPN tunnel changed');
    for (const row of p.nat) vpn.ipt('-t','nat','-C','POSTROUTING',...row);
    if (p.mark) {
      vpn.ipt('-t','mangle','-C','PREROUTING',...p.mark);
      vpn.auditRoutes(p.routes);
    }
    rows.push(...p.filter);
  }
  return rows;
}
function handle(input) {
  require('./lan-web').profile();
  const old=state();
  if (input==='list') {
    const status={};
    for (const role of roles) {
      const path=dir(role),active=json(path+'active');
      status[role]={ip:active?.ip||'',connected:[]};
      if (role==='server'&&active&&fs.existsSync(path+'status')) {
        const names=read(path+'status').split('\n').filter(l=>l.startsWith('CLIENT_LIST\t')).map(l=>l.split('\t')[1]);
        status.server.connected=old.server.peers.filter(p=>names.includes(p.cn)).map(p=>p.cn);
      }
    }
    return {...old,status};
  }
  if (fs.existsSync(root+'safeguard-checkpoint')) fail('Network trial pending');
  let next;
  try {next=change(old,input,context(input?.role==='server'?'server':'client'),busy());}
  catch(err) {return {error:err.message};}
  const role=input.role;
  if (role==='client'&&next.client.enabled) require('./vpn-routing').sync();
  // Stop before revoking. Never restore a revoked certificate on restart failure.
  if (old[role].enabled) service(role,'stop');
  try { save(file,JSON.stringify(next)); }
  catch(err) {
    if (old[role].enabled) service(role,'start');
    throw err;
  }
  if (next[role].enabled) {
    try {service(role,'start');}
    catch {
      service(role,'stop');
      next[role].enabled=false;
      save(file,JSON.stringify(next));
      return {error:'OpenVPN startup failed. Refresh and check the service journal.'};
    }
  }
  return handle('list');
}
async function selftest() {
  if (fs.readlinkSync('/proc/self/ns/net')===fs.readlinkSync('/proc/1/ns/net')) fail('Isolated namespace required');
  if (!/OpenVPN 2\.(?:[6-9]|\d{2})\./.test(run('/usr/sbin/openvpn',['--version']))) fail('OpenVPN 2.6 or newer required');
  vpn.ip('tuntap','add','dev',dev.client,'mode','tun');
  vpn.ip('tuntap','del','dev',dev.client,'mode','tun');
  const tmp=fs.mkdtempSync('/run/firewalla-ovpn.'),children=[];
  try {
    certificate(tmp+'/ca','Test-CA');
    certificate(tmp+'/server','firewalla-server','serverAuth',tmp+'/ca');
    certificate(tmp+'/peer','test-peer','clientAuth',tmp+'/ca');
    run('/usr/sbin/openvpn',['--genkey','secret',tmp+'/tls.key']);
    const text=exportProfile({...empty.server,endpoint:'127.0.0.1'},{ca:read(tmp+'/ca.crt'),cert:read(tmp+'/peer.crt'),
      key:read(tmp+'/peer.key'),'tls-crypt':read(tmp+'/tls.key')});
    const client=parseProfile(parseProfile(text).body);
    vpn.ip('link','set','lo','up');
    fs.mkdirSync(tmp+'/ccd');
    save(tmp+'/ccd/test-peer','ifconfig-push 10.190.0.2 255.255.255.0\n');
    const server=serverConfig(empty.server,{network:'10.10.0.0/24',gateway:'10.10.0.1'},tmp+'/',tmp+'/');
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    for (const [role,body] of [['server',server],['client',client.body+'dev '+dev.client+'\nroute-nopull\n']]) {
      const path=tmp+'/'+role,log=path+'.log';
      save(path+'.conf',body+'dev-type tun\ndisable-dco\nallow-compression no\ntls-version-min 1.2\nroute-noexec\nifconfig-noexec\nverb 3\n');
      const child=require('node:child_process').spawn('/usr/sbin/openvpn',['--config',path+'.conf','--log',log],{stdio:'ignore'});
      children.push(child);
      const until=Date.now()+10000;
      while (!fs.existsSync(log)||!read(log).includes('Initialization Sequence Completed')) {
        if (child.exitCode!==null||Date.now()>until) {
          if (fs.existsSync(log)) console.error(read(log).split('\n').slice(-9).join('\n'));
          fail('Isolated OpenVPN '+role+' test failed');
        }
        await wait(100);
      }
    }
  } finally {
    await Promise.all(children.map(child=>new Promise(resolve=>{
      if (child.exitCode!==null||child.signalCode) return resolve();
      child.once('exit',resolve);
      child.kill('SIGTERM');
      setTimeout(()=>child.kill('SIGKILL'),1500).unref();
    })));
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
module.exports={dev,handle,boot,audit,reserved,change,empty,parseProfile,exportProfile,serverConfig,planFor,certificate};
if (require.main===module) {
  const [cmd,arg]=process.argv.slice(2);
  process.umask(0o077);
  if (process.getuid()!==0) fail('Ubuntu root helper only');
  if (cmd==='selftest') selftest();
  else if (roles.includes(arg)&&['prepare','up','down'].includes(cmd)) ({prepare,up,down})[cmd](arg);
  else if (['issue','import'].includes(cmd)&&arg&&process.argv.length===4) {
    if (process.env.FW_OVPN_LOCK!=='1') {
      const result=require('node:child_process').spawnSync('/usr/bin/flock',['-w','5','/run/firewalla-policy.lock',
        process.execPath,'--no-addons',__filename,cmd,arg],{env:{...process.env,FW_OVPN_LOCK:'1'},stdio:'inherit'});
      process.exitCode=result.status??1;
    } else {
      require('./lan-web').profile();
      if (fs.existsSync(root+'safeguard-checkpoint')) fail('Finish router setup first');
      fs.mkdirSync(keys,{mode:0o700,recursive:true});
      try { if (cmd==='issue') issue(arg);else importClient(arg); }
      catch {console.error('Check disabled role, server settings, unique profile name or root-only inline profile.');process.exitCode=1;}
    }
  } else fail('Expected issue NAME or import FILE');
}
