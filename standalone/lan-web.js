'use strict';

// Serve HTTP on the LAN gateway. FireApi stays on loopback and handles authentication.
const fs = require('node:fs');
const http = require('node:http');
const {BlockList,isIPv4} = require('node:net');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const backend = '127.0.0.1';
const port = 80;

function profile() {
  const text = fs.readFileSync('/etc/firewalla/network.json','utf8');
  const id = createHash('sha256').update(text).digest('hex');
  const active = JSON.parse(fs.readFileSync('/run/firewalla-network/active.json','utf8'));
  const {lan,network,gateway} = require('../firerouter/core/ubuntu').render(JSON.parse(text));
  if (id !== active.id || id !== fs.readFileSync('/etc/firewalla/confirmed','utf8').trim() ||
      active.lan !== lan || active.gateway !== gateway) throw Error('Expected a confirmed, running LAN');
  return {lan,network,gateway};
}

function rule({lan,network,gateway}) {
  return ['-i',lan,'-s',network,'-d',gateway,'-p','tcp','--dport',String(port),
    '-m','conntrack','--ctstate','NEW','-m','comment','--comment','firewalla-lan-web','-j','RETURN'];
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
  const current = profile();
  if (Object.keys(current).some(k=>current[k] !== settings[k]) || !matches('INPUT','-j','FIREWALLA_IN'))
    throw Error('LAN or firewall changed. Run --lan-web again.');
  if (!matches(...args)) run('-I',...args);
}

function listener({gateway,network},apiPort=8838) {
  const [base,bits] = network.split('/');
  const lan = new BlockList();
  lan.addSubnet(base,Number(bits));
  if (!isIPv4(gateway) || !lan.check(gateway)) throw Error('Invalid LAN gateway');
  return http.createServer({requestTimeout:30000},(req,res)=>{
    const explicit = gateway+':'+req.socket.localPort;
    const host = req.socket.localPort === 80 ? gateway : explicit;
    const origin = req.headers.origin;
    if (req.socket.localAddress !== gateway || !lan.check(req.socket.remoteAddress) ||
        (req.headers.host !== host && req.headers.host !== explicit) ||
        (origin !== undefined && origin !== 'http://'+host) ||
        !['GET','POST'].includes(req.method) || !/^\/(?![\/\\])/.test(req.url) ||
        (req.method==='POST' && (!origin || req.headers['x-firewalla'] !== '1'))) {
      res.writeHead(403).end();
      return;
    }
    // Allowlist forwarded headers. The API still authenticates and validates every request.
    const headers = {host:backend+':'+apiPort};
    if (origin) headers.origin = 'http://'+headers.host;
    for (const key of ['x-firewalla','content-type'])
      if (req.headers[key]) headers[key] = req.headers[key];
    const sid = /(?:^|;\s*)firewalla_lan_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '');
    if (sid) headers.cookie = 'firewalla_session='+sid[1];
    const upstream = http.request({hostname:backend,port:apiPort,method:req.method,path:req.url,headers},response=>{
      const out = {...response.headers};
      delete out.connection;
      delete out['keep-alive'];
      if (out['set-cookie']) out['set-cookie'] = out['set-cookie'].map(value=>
        value.replace(/^firewalla_session=/,'firewalla_lan_session='));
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

module.exports = {listener,rule};
if (require.main === module) {
  const [action,lan,network,gateway] = process.argv.slice(2);
  if (action === 'profile') {
    const p = profile();
    console.log(p.lan,p.network,p.gateway);
  } else if (action === 'open' || action === 'close') {
    firewall(action,{lan,network,gateway});
  } else if (action === 'serve') {
    listener({gateway,network}).listen(port,gateway);
  } else throw Error('Invalid LAN web action');
}
