'use strict';

// Serve HTTP or local HTTPS on the LAN gateway or a private WAN address. FireApi stays on loopback and handles authentication.
const fs = require('node:fs');
const http = require('node:http');
const {BlockList,isIPv4} = require('node:net');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const backend = '127.0.0.1';
const port = 80;

const wanFile = '/run/firewalla-network/wan-web.json';

function wanSettings(wan,addresses) {
  const ips = (addresses[wan] || []).filter(a=>a.family === 'IPv4' && !a.internal);
  if (ips.length !== 1 || !isIPv4(ips[0].address) ||
      !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ips[0].address))
    throw Error('WAN access requires one private IPv4 WAN address');
  return {lan:wan,network:'0.0.0.0/0',gateway:ips[0].address,isWan:true};
}

function checkedSettings(plan,active,id,confirmed,addresses,isWan=false) {
  const {wan,lan,network,gateway} = plan;
  if (id !== active.id || id !== confirmed || active.lan !== lan || active.wan !== wan)
    throw Error('Router profile or interfaces do not match the confirmed configuration');
  // active.gateway is the upstream next hop. Verify our LAN IP on the live NIC.
  if (!addresses[lan]?.some(a=>a.family === 'IPv4' && a.address === gateway))
    throw Error('Expected LAN address '+gateway+' on '+lan);
  return isWan ? wanSettings(wan,addresses) : {lan,network,gateway};
}

function profile(isWan=false) {
  const text = fs.readFileSync('/etc/firewalla/network.json','utf8');
  const id = createHash('sha256').update(text).digest('hex');
  const active = JSON.parse(fs.readFileSync('/run/firewalla-network/active.json','utf8'));
  const p = checkedSettings(require('../firerouter/core/ubuntu').render(JSON.parse(text)),active,id,
    fs.readFileSync('/etc/firewalla/confirmed','utf8').trim(),require('node:os').networkInterfaces(),isWan);
  const file='/etc/systemd/system/firewalla-lan-web.service.d/management.conf';
  if (!fs.existsSync(file)) return p;
  if (isWan) throw Error('WAN HTTP disabled in HTTPS mode');
  const source=fs.readFileSync(file,'utf8').match(/^Environment=OPENWALLA_SOURCE=(.+)$/m)?.[1];
  return restricted(p,source);
}

function restricted(p,source) {
  const [base,bits]=p.network.split('/');
  const [ip,n]=String(source).split('/');
  const allowed=new BlockList();
  allowed.addSubnet(base,+bits);
  if (!isIPv4(ip) || !allowed.check(ip) || !Number.isInteger(+n) || +n<+bits || +n>32 ||
      source!==ip+'/'+Number(n) || ip.split('.').reduce((v,x)=>v*256+Number(x),0) % 2**(32-n))
    throw Error('Use a network CIDR within the confirmed LAN or a single LAN address with /32');
  return {...p,source,port:443};
}

function rule({lan,network,gateway,isWan,source,port=80}) {
  return ['-i',lan,'-s',source||network,'-d',gateway,'-p','tcp','--dport',String(port),
    '-m','conntrack','--ctstate','NEW','-m','comment','--comment',isWan?'firewalla-wan-web':'firewalla-lan-web','-j','RETURN'];
}

function firewall(action,settings) {
  const run = (...args)=>execFileSync('/usr/sbin/iptables',['-w','5',...args],{stdio:'pipe'});
  const matches = (...args)=>{
    try { run('-C',...args); return true; }
    catch (e) { if (e.status === 1) return false; throw e; }
  };
  const args = ['FIREWALLA_IN',...rule(settings)];
  if (action === 'close') {
    if (matches(...args)) run('-D',...args);
    return;
  }
  const current = profile(settings.isWan);
  if (Object.keys(current).some(k=>current[k] !== settings[k]) || !matches('INPUT','-j','FIREWALLA_IN'))
    throw Error('Network or firewall changed. Recheck the dashboard settings.');
  if (matches(...args)) return;
  if (!settings.isWan) return run('-I',...args);
  // Preserve the guard's anti-spoof and invalid-packet drops.
  const lines = run('-S',args[0]).toString().trim().split('\n').filter(line=>line.startsWith('-A '));
  if (lines.at(-1) !== '-A FIREWALLA_IN -j DROP') throw Error('Unexpected input guard');
  run('-I',args[0],String(lines.length),...args.slice(1));
}

function listener({gateway,network,isWan,source},apiPort=8838,tls) {
  const [base,bits] = network.split('/');
  const lan = new BlockList();
  lan.addSubnet(base,Number(bits));
  if (!isIPv4(gateway) || !lan.check(gateway) || (isWan ? network !== '0.0.0.0/0' : Number(bits) === 0))
    throw Error('Invalid LAN or WAN gateway');
  if (source) {
    if (!tls || isWan) throw Error('HTTPS required');
    restricted({network},source);
  }
  const clients=new BlockList();
  const [ip,prefix]=(source||network).split('/');
  clients.addSubnet(ip,+prefix);
  const cookie = tls ? '__Host-openwalla' : isWan ? 'firewalla_wan_session' : 'firewalla_lan_session';
  const session = new RegExp('(?:^|;\\s*)'+cookie+'=([a-f0-9]{64})(?:;|$)');
  return (tls?require('node:https'):http).createServer({...tls,minVersion:'TLSv1.2',requestTimeout:30000},(req,res)=>{
    const explicit = gateway+':'+req.socket.localPort;
    const host = req.socket.localPort === (tls?443:80) ? gateway : explicit;
    const origin = req.headers.origin;
    if (req.socket.localAddress !== gateway || !clients.check(req.socket.remoteAddress) ||
        (req.headers.host !== host && req.headers.host !== explicit) ||
        (origin !== undefined && origin !== (tls?'https://':'http://')+host) ||
        !['GET','POST'].includes(req.method) || !/^\/(?![\/\\])/.test(req.url) ||
        (req.method==='POST' && (!origin || req.headers['x-firewalla'] !== '1'))) {
      res.writeHead(403).end();
      return;
    }
    // Allowlist forwarded headers. The API still authenticates and validates every request.
    const headers = {host:backend+':'+apiPort};
    if (!isWan && req.url==='/v1/time-request') headers['x-openwalla-lan']=req.socket.remoteAddress;
    if (origin) headers.origin = 'http://'+headers.host;
    for (const key of ['x-firewalla','content-type'])
      if (req.headers[key]) headers[key] = req.headers[key];
    const sid = session.exec(req.headers.cookie || '');
    if (sid) headers.cookie = 'firewalla_session='+sid[1];
    const upstream = http.request({hostname:backend,port:apiPort,method:req.method,path:req.url,headers},response=>{
      const out = {...response.headers};
      delete out.connection;
      delete out['keep-alive'];
      if (out['set-cookie']) out['set-cookie'] = out['set-cookie'].map(value=>
        value.replace(/^firewalla_session=/,cookie+'=')+(tls?'; Secure':''));
      res.writeHead(response.statusCode,out);
      response.on('error',()=>res.destroy());
      response.pipe(res);
    });
    upstream.setTimeout(35000,()=>upstream.destroy());
    upstream.on('error',()=>{ if (!res.headersSent) res.writeHead(502).end(); else res.destroy(); });
    res.on('close',()=>upstream.destroy());
    if (req.method === 'POST') req.pipe(upstream);
    else upstream.end();
  });
}

function wanAction(action) {
  if (action === 'prepare-wan') {
    fs.writeFileSync(wanFile,JSON.stringify(profile(true)),{mode:0o644,flag:'wx'});
    return;
  }
  if (action === 'close-wan' && !fs.existsSync(wanFile)) return;
  const settings = JSON.parse(fs.readFileSync(wanFile,'utf8'));
  if (action === 'serve-wan') {
    const server = listener(settings);
    server.listen(port,settings.gateway,()=>execFileSync('/usr/bin/systemd-notify',['--ready']));
    process.on('SIGTERM',()=>{
      server.close();
      server.closeAllConnections();
    });
  } else if (action === 'open-wan') {
    // Only open the firewall after the unprivileged listener has bound successfully.
    firewall('open',settings);
    fs.writeFileSync(wanFile+'.active',JSON.stringify({address:settings.gateway}),{mode:0o644});
  } else if (action === 'close-wan') {
    fs.rmSync(wanFile+'.active',{force:true});
    firewall('close',settings);
    fs.rmSync(wanFile);
  } else throw Error('Invalid WAN web action');
}

module.exports = {restricted,profile,listener,rule,wanSettings,checkedSettings};
if (require.main === module) {
  const [action,lan,network,gateway] = process.argv.slice(2);
  const base={lan,network,gateway};
  const settings=process.env.OPENWALLA_SOURCE ? restricted(base,process.env.OPENWALLA_SOURCE) : base;
  if (action.endsWith('-wan')) wanAction(action);
  else if (action === 'profile') {
    const p = profile();
    console.log(p.lan,p.network,p.gateway);
  } else if (action === 'open' || action === 'close') {
    firewall(action,settings);
  } else if (action === 'serve') {
    const read=name=>fs.readFileSync(process.env.CREDENTIALS_DIRECTORY+'/'+name);
    const tls=settings.source ? {key:read('dashboard.key'),cert:read('dashboard.crt')} : undefined;
    listener(settings,8838,tls).listen(settings.port||port,gateway);
  } else throw Error('Invalid LAN web action');
}
