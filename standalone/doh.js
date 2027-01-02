'use strict';

const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {isIP,isIPv4}=require('node:net');
const {DNSCryptConfig}=require('../extension/dnscrypt/config');
const {servers}=require('../extension/dnscrypt/defaultServers.json');
const {publish}=require('../sensor/adblockCore');
const ports={cloudflare:8854,google:8855,quad9:8856,unbound:8953};
const root='/etc/firewalla/adblock/';
const config='/run/firewalla-network/dnsmasq.conf';
const unit=name=>name==='unbound'?'firewalla-unbound.service':'firewalla-doh@'+name+'.service';
const run=(bin,...args)=>execFileSync(bin,args,{encoding:'utf8',timeout:12000,stdio:'pipe'}).trim();
const ctl=(...args)=>run('/usr/bin/systemctl',...args);
const read=file=>fs.readFileSync(file,'utf8');
const write=(file,text)=>publish(file,async tmp=>{
  await fs.promises.writeFile(tmp,text,{mode:0o644});
  await fs.promises.chmod(tmp,0o644);
});

function validate(name) {
  if (name!=='off' && (typeof name!=='string' || !Object.hasOwn(ports,name))) throw Error('Unknown provider');
  return name;
}

function endpoint(server) {
  // The bundled stamps carry IPv4 endpoints. No bootstrap lookup or remote catalog.
  const stamp=Buffer.from(server.stamp.replace(/^sdns:\/*/,''),'base64url');
  const ip=stamp.subarray(10,10+stamp[9]).toString();
  if (stamp[0]!==2 || !isIPv4(ip)) throw Error('Expected a static DoH endpoint');
  return ip;
}

function render(name) {
  if (validate(name)==='off') throw Error('Missing provider');
  const core=new DNSCryptConfig(console);
  const selected=core.filterUsableServers(servers).filter(s=>s.name===name);
  if (selected.length!==1) throw Error('Missing DNS stamp');
  endpoint(selected[0]);
  const template=read(__dirname+'/../extension/dnscrypt/dnscrypt.template.toml');
  return core.renderConfig(template,{localPort:ports[name]},selected,[name])
    .replace(/^listen_addresses = .*$/m,"listen_addresses = ['127.0.0.1:"+ports[name]+"']")
    .replace(/^bootstrap_resolvers = .*$/m,'bootstrap_resolvers = []')
    .replace('ignore_system_dns = false','ignore_system_dns = true')
    .replace('netprobe_timeout = 60','netprobe_timeout = 0')
    .replace(/^netprobe_address = .*$/m,'')
    .replace('cache = true','cache = false');
}

// The first comment and all scoped block/allow directives belong to Ad Block.
function upstreams(text) { return (text.match(/^server=[^/\n][^\n]*\n/gm)||[]).join(''); }
function replace(text,upstream) {
  if (!upstream) throw Error('Missing upstream');
  return text.replace(/^server=[^/\n][^\n]*\n/gm,'')+upstream;
}
function selected(text) {
  const upstream=upstreams(text);
  for (const [name,port] of Object.entries(ports))
    if (upstream==='server=127.0.0.1#'+port+'\n') return name;
  if (upstream.includes('#')) throw Error('Unexpected proxy configuration');
  return 'off';
}
function target(name,defaults) {
  if (validate(name)!=='off') return 'server=127.0.0.1#'+ports[name]+'\n';
  if (!defaults || !defaults.trim().split('\n').every(line=>line.startsWith('server=') && isIP(line.slice(7)) && !line.includes('%')))
    throw Error('Invalid router upstreams');
  return defaults;
}
function defaults(conf) {
  return (conf.match(/^# original server=.+\n/gm)||[]).map(line=>line.slice(11)).join('');
}
// Keep the signed router defaults intact. A DoH provider always takes precedence.
function configured(original,settings='/etc/firewalla/local-dns.json') {
  if (!fs.existsSync(settings)) return original;
  const {servers}=JSON.parse(read(settings));
  return servers.length?target('off',servers.map(ip=>{
    if (typeof ip!=='string'||!isIP(ip)||ip.includes('%')) throw Error('Invalid DNS server');
    return 'server='+ip+'\n';
  }).join('')):original;
}
async function prepare(dir=root,file=config,start=name=>ctl('--no-block','start',unit(name))) {
  const conf=read(file),old=read(dir+'servers'),name=selected(old);
  const original=upstreams(conf);
  target('off',original);
  const upstream=target(name,dir===root?configured(original):original);
  if (name!=='off') start(name);
  await write(dir+'upstream',upstream);
  await write(dir+'servers',replace(old,upstream));
  // No second default server is left behind for dnsmasq to retry in plaintext.
  fs.writeFileSync(file,conf.replace(/^server=/gm,'# original server='));
}

function status() {
  const installed=fs.existsSync('/etc/systemd/system/firewalla-network.service.d/doh.conf');
  const plain='/run/firewalla-dns-policy/plain.conf';
  const ready=installed && fs.existsSync(config) && !!defaults(read(config)) &&
    fs.existsSync(plain) && read(plain).includes('servers-file='+root+'upstream\n');
  const provider=selected(read(root+'servers'));
  let running=false;
  if (provider!=='off') {
    try { ctl('is-active','--quiet',unit(provider)); running=true; } catch {}
  }
  return {installed,ready,provider,running};
}
function probe(name) {
  if (name==='unbound') require('./unbound').verify((domain,type)=>run('/usr/bin/dig','-r','@127.0.0.1',
    '-p','8953','+dnssec','+timeout=4','+tries=1','+noall','+comments',domain,type));
  for (const protocol of ['+notcp','+tcp']) {
    const result=run('/usr/bin/dig','-r','@127.0.0.1','-p',String(ports[name]),protocol,
      '+timeout=3','+tries=3','+noall','+answer','example.com.','A');
    if (!/\sIN\s+A\s+\d+\./.test(result)) throw Error('DoH probe failed');
  }
}
function signal() {
  const runtime='/run/firewalla-network/';
  const vlans=fs.readdirSync(runtime).filter(f=>/^vlan-[1-9]\d{0,3}\.ready$/.test(f))
    .map(f=>'firewalla-vlan@'+Number(f.slice(5,-6)));
  for (const service of ['firewalla-dns-plain','firewalla-network',...vlans]) {
    const pid=Number(ctl('show','-p','MainPID','--value',service));
    if (!Number.isInteger(pid) || pid<=1 || read('/proc/'+pid+'/cmdline').split('\0')[0]!=='/usr/sbin/dnsmasq')
      throw Error('DNS listener unavailable');
    ctl('kill','--kill-whom=main','--signal=HUP',service);
  }
}

async function switchProvider(name,original,io) {
  const old=io.read('servers'),previous=selected(old),upstream=target(name,original);
  const before=io.read('upstream');
  if (before!==upstreams(old)) throw Error('Inconsistent DNS state');
  const next=replace(old,upstream);
  let changed=false;
  try {
    if (name!=='off') await io.start(name);
    if (next===old) return;
    await io.check(next);
    await io.write('upstream',upstream);
    changed=true;
    await io.write('servers',next);
    await io.signal();
  } catch (err) {
    if (changed) {
      await io.write('upstream',before);
      await io.write('servers',old);
      await io.signal();
    }
    if (name!=='off' && name!==previous) io.stop(name);
    throw err;
  }
  if (previous!=='off' && previous!==name) io.stop(previous);
}

async function change(name) {
  if (!status().ready || !require('./adblock').resolverPID()) throw Error('Reboot to attach DoH');
  const conf=read(config),original=defaults(conf);
  return switchProvider(name,conf.includes('addn-hosts=/run/firewalla-network/local.hosts')?configured(original):original,{
    read:key=>read(root+key),write:(key,text)=>write(root+key,text),
    check:input=>execFileSync('/usr/sbin/dnsmasq',['--test','--conf-file=-'],{input,stdio:'pipe',timeout:15000}),
    start:provider=>{
      ctl('start',unit(provider));
      // Give the proxy time to establish its initial TLS connection.
      for (let i=0;;i++) {
        try { probe(provider); ctl('is-active','--quiet',unit(provider)); break; }
        catch (err) { if (i>=2) throw err; run('/usr/bin/sleep','1'); }
      }
    },
    signal,stop:provider=>ctl('stop',unit(provider))
  });
}
module.exports={configured,signal,write,endpoint,render,validate,upstreams,replace,selected,defaults,target,status,switchProvider,change,prepare};
if (require.main===module) {
  const [action,name]=process.argv.slice(2);
  if (action==='render') process.stdout.write(render(name));
  else (action==='prepare'?prepare():action==='set'?change(name):Promise.reject(Error('Invalid DoH action')))
    .catch(err=>{console.error(err.message);process.exitCode=1;});
}
