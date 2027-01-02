'use strict';

// Inspect only. Reuse the router's renderers and the confirmed SSH exception.
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {rules,management} = require('./hardening');
const {render} = require('../firerouter/core/ubuntu');
const {forwarding} = require('../firerouter/core/ubuntu-network');
const dns = require('./dns-policy');
const web = require('./lan-web');
const hash = text => createHash('sha256').update(text).digest('hex');
const run = (cmd,...args) => execFileSync(cmd,args,{timeout:8000,encoding:'utf8'}).trim();
function requireState(ok,message) {
  if (!ok) throw Error(message);
}

// Some upgraded profiles retain extra copies of the same native DNS returns.
// Ignore only identical repeats scoped to this LAN, after the family hooks.
function inputRules(lines,{network,gateway,lan},warn=console.warn) {
  const known = new Set(['tcp','udp'].map(proto=>
    `-A FIREWALLA_IN -s ${network} -d ${gateway}/32 -i ${lan} -p ${proto} -m ${proto} --dport 1054 -m conntrack --ctstate DNAT --ctproto ${proto==='tcp'?6:17} --ctorigdstport 53 -j RETURN`));
  const unique=lines.filter((line,i)=>!known.has(line) || lines.indexOf(line)===i);
  if (unique.length!==lines.length) {
    const lastFamily=lines.findLastIndex(l=>l.endsWith(' -j FW_DNS_FAMILY'));
    requireState(lastFamily>=0 && lines.findIndex(l=>known.has(l))>lastFamily,'Native DNS before family policy');
    warn('WARNING: '+(lines.length-unique.length)+' duplicate LAN DNS port 1054 rules. Recheck after reboot.');
  }
  return unique;
}

function firewall(text,settings,lan,wan,exec=run,vlans=[],access=[],backup=null,staticRows=[],nat=false,ipv6=false,vpn=[]) {
  const profile = JSON.parse(text);
  const plan = render(profile);
  const guards = Object.fromEntries(['ip6tables','iptables'].map(t=>[t,rules(profile,settings.connection,t)]));
  requireState(settings.profile===hash(text) && settings.approved===hash(JSON.stringify(guards)),
    'Firewall approval does not match the router configuration');
  const hooks = dns.rules({...plan,nativeCapable:true,familyCapable:true,bypassCapable:true},dns.defaults);
  const v4 = guards.iptables.map(line=>line.slice(3).split(' '));
  v4.push(...hooks.filter.hooks.map(h=>h.split(' ')),
    ...forwarding(plan).map(args=>['FIREWALLA_FWD',...args]),['FIREWALLA_IN',...web.rule(lan)]);
  for (const v of vlans) {
    const p=require('../firerouter/core/vlan_lan').plan(v,plan.wan);
    v4.push(...p.filter);
    exec('iptables','-w','5','-t','nat','-C','POSTROUTING',...p.nat);
  }
  if (backup) {
    const tagged=vlans.map(v=>require('../firerouter/core/vlan_lan').plan(v,plan.wan));
    const extra=require('../firerouter/core/standby').extra([plan,...tagged],backup);
    v4.push(...extra.filter,...require('../firerouter/core/standby').host(plan.network,backup));
    for (const row of extra.nat) exec('iptables','-w','5','-t','nat','-C','POSTROUTING',...row);
  }
  v4.push(...staticRows,...vpn);
  if (access.length) v4.push(...require('./segments').rules({items:vlans,access},plan));
  if (wan) v4.push(['FIREWALLA_IN',...web.rule(wan)]);
  for (const [tool,stem,expected] of [
    ['iptables','FIREWALLA',v4],
    ['ip6tables','FIREWALLA6',guards.ip6tables.map(line=>line.slice(3).split(' '))]
  ]) {
    const ipt = (...args)=>exec(tool,'-w','5',...args);
    const list = chain=>ipt('-S',chain).split('\n').filter(l=>l.startsWith('-A '+chain+' '));
    for (const [base,suffix] of [['INPUT','_IN'],['FORWARD','_FWD']]) {
      const chain = stem+suffix;
      requireState(list(base)[0]==='-A '+base+' -j '+chain,tool+' first hook changed on '+base);
      const raw = list(chain);
      if (ipv6 && tool==='ip6tables') {
        const hook=require('./ipv6').hooks.find(h=>h.startsWith(chain+' '));
        requireState(raw.shift()==='-A '+hook,'Missing or misplaced IPv6 hook');
      }
      if (nat && chain==='FIREWALLA_FWD') {
        const index=raw.indexOf('-A '+require('./nat').hook);
        requireState(index===0||index===1,'Missing or misplaced DNAT guard');
        raw.splice(index,1);
      }
      // Only ignore an independently verified, non-terminating sampler directly
      // before the default drop. All original guard checks still apply.
      if (raw.at(-2)?.includes(' -j LOG ')) require('./blocked').verifySampler(chain,raw,ipt);
      const lines = chain==='FIREWALLA_IN' ? inputRules(raw,plan) : raw;
      requireState(raw.at(-1)==='-A '+chain+' -j DROP',chain+' missing terminal drop');
      const count=expected.filter(([c])=>c===chain).length;
      requireState(lines.length===count,chain+' expected '+count+' rules, found '+lines.length);
      if (chain==='FIREWALLA_FWD')
        requireState(lines[0].endsWith(' -j FW_DNS_FORWARD') && lines[1].endsWith(' -j FIREWALLA_POLICY'),
          'DNS and device policies must precede forwarding');
      if (chain==='FIREWALLA_FWD' && (access.length || staticRows.length)) {
        for (const [i,line] of lines.entries()) {
          if (line.includes('--ctdir ORIGINAL') && line.endsWith(' -j ACCEPT'))
            requireState(lines[i-1]===line.replace(/ -j ACCEPT$/, ' -j FIREWALLA_POLICY'),
              'Inter-LAN accept must follow device policy');
        }
      }
      if (chain==='FIREWALLA_IN') {
        const index = token=>lines.findIndex(l=>l.includes(token));
        requireState(index(' -j DROP') >= 0 && index(' -j DROP') < index('--ctstate INVALID') &&
          index('--ctstate INVALID') < index('ESTABLISHED') && index('ESTABLISHED') < lines.findIndex(l=>l.includes(' -i '+plan.wan+' ') && l.includes('--dport '+management(settings.connection).port+' ') && l.includes('--ctstate NEW')),
          'Host guard order changed');
      }
    }
    for (const args of expected) ipt('-C',...args);
  }
  for (const h of hooks.nat.hooks) exec('iptables','-w','5','-t','nat','-C',...h.split(' '));
  exec('iptables','-w','5','-t','nat','-C','POSTROUTING',...plan.nat);
}

function listeners(output,allowed,webPort=80) {
  const found = new Set();
  for (const line of output.trim().split('\n')) {
    const local = line.trim().split(/\s+/)[3] || '';
    const port = local.slice(local.lastIndexOf(':')+1);
    const addr = local.slice(0,local.lastIndexOf(':'));
    if (port==='80'||port==='443') requireState(+port===webPort && allowed.includes(addr),'Unexpected HTTP listener '+local);
    else if (['6379','8837','8838'].includes(port))
      requireState(['127.0.0.1','[::1]'].includes(addr),'Expected loopback listener on '+port);
    found.add(local);
  }
  for (const socket of ['127.0.0.1:6379','127.0.0.1:8837','127.0.0.1:8838',...allowed.map(a=>a+':'+webPort)])
    requireState(found.has(socket),'Missing listener '+socket);
}

function main() {
  const read = file=>fs.readFileSync('/etc/firewalla/'+file,'utf8');
  const admin = fs.lstatSync('/etc/firewalla/admin.sha256');
  requireState(admin.isFile() && admin.uid===0 && (admin.mode&0o777)===0o600 &&
    /^(?:scrypt-v1:[a-f0-9]{32}:)?[a-f0-9]{64}$/.test(read('admin.sha256').trim()),'Expected root-only administrator digest');
  const lan = web.profile();
  const wan = fs.existsSync('/etc/firewalla/wan-web.enabled') ? web.profile(true) : null;
  if (wan) console.warn('WARNING: WAN HTTP enabled for all reachable sources. Disable under Network after testing.');
  const state=fs.existsSync('/etc/firewalla/vlans.json') ?
    require('./vlans').handle('list'):{items:[]};
  const vlans=state.items.filter(v=>v.enabled && v.ipv4);
  for (const v of vlans) {
    requireState(v.online && v.status==='enabled','VLAN '+v.vid+' routing unavailable');
    run('systemctl','is-active','--quiet','firewalla-vlan@'+v.vid+'.service');
  }
  const backup=fs.existsSync('/etc/firewalla/standby.json')?JSON.parse(read('standby.json')).name:null;
  if (backup) {
    run('systemctl','is-active','--quiet','firewalla-standby.service');
    const status=JSON.parse(fs.readFileSync('/run/firewalla-network/wan-health.json','utf8'));
    requireState(status.name===backup && Date.now()-status.checkedAt<60000,'Standby probes stale');
    if (fs.existsSync('/etc/firewalla/wan-policies.json'))
      require('./policy-routing').audit(JSON.parse(read('wan-policies.json')),status,run);
  }
  firewall(read('network.json'),JSON.parse(read('hardening.json')),lan,wan,run,vlans,state.access,backup,require('./addressing').audit(),require('./nat').audit(),require('./ipv6').audit(),[...require('./wireguard').audit(),...require('./openvpn').audit(),...require('./services').audit()]);
  require('./geo-inbound').audit(JSON.parse(fs.readFileSync('/run/firewalla-network/policies.json')),run);
  require('./vpn-routing').audit();
  require('./path-audit').audit();
  require('./local-dns').audit();
  listeners(run('ss','-H','-lnt'),[lan.gateway,...(wan?[wan.gateway]:[])],lan.port);
  requireState(run('redis-cli','-h','127.0.0.1','--raw','CONFIG','GET','protected-mode')==='protected-mode\nyes',
    'Redis protected mode unavailable');
  for (const worker of ['router','main','api','monitor','speed']) {
    const unit='firewalla@'+worker+'.service';
    const pid=run('systemctl','show','-p','MainPID','--value',unit);
    requireState(/^[1-9]\d*$/.test(pid) && fs.readlinkSync('/proc/'+pid+'/exe')==='/opt/firewalla/bin/node',
      unit+' needs the managed Node runtime');
    const status=fs.readFileSync('/proc/'+pid+'/status','utf8');
    requireState(/^Uid:\s+[1-9]\d*\s+[1-9]\d*\s/m.test(status) && /^NoNewPrivs:\s+1$/m.test(status) &&
      /^CapEff:\s+0+$/m.test(status),unit+' privilege mismatch');
  }
  console.log('Host guards, IPv6 forwarding policy, DNS hooks, NAT, dashboard listeners, Redis and worker privileges verified.');
}
module.exports={firewall,listeners,inputRules};
if (require.main===module) {
  try { main(); } catch (err) { console.error('Security check failed: '+err.message); process.exitCode=1; }
}
