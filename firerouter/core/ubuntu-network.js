'use strict';

// Privileged systemd helper. No HTTP input, shell interpolation or appliance hooks.
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {Address4} = require('ip-address');
const {render} = require('./ubuntu');
const dir = '/run/firewalla-network';
const overlay = '/run/netplan/99-firewalla-router.yaml';
const journal = dir + '/undo.json';
const profile = '/etc/firewalla/network.json';
const run = (cmd, ...args) => execFileSync(cmd, args, {encoding:'utf8', timeout:30000}).trim();
const read = file => fs.readFileSync(file, 'utf8');
const save = (path, data) => {
  fs.writeFileSync(path + '.new', JSON.stringify(data), {mode:0o600});
  fs.renameSync(path + '.new', path);
};

const forwarding=require('./forwarding');

function apply(config, sys) {
  const plan = render(config);
  const {wan, lan, network, netplan, nat} = plan;
  const {execute, write, remember} = sys;
  const ip = (...args) => JSON.parse(execute('ip', '-j', '-4', ...args));
  execute('systemctl', 'is-active', '--quiet', 'systemd-networkd');
  if (plan.auto) execute('systemctl', 'is-active', '--quiet', 'systemd-resolved');
  if (execute('sysctl', '-n', 'net.ipv4.ip_forward') !== '0')
    throw Error('Requires a dedicated host with IPv4 forwarding initially off');
  if (execute('iptables', '-w', '5', '-S', 'FORWARD').split('\n').some(line => line.startsWith('-A ')))
    throw Error('Existing forwarding rules found, refusing to override them');
  const addresses = name => ip('address', 'show', 'dev', name)[0]?.addr_info || [];
  if (addresses(lan).length) throw Error('LAN must be unaddressed before activation');
  const previous = addresses(wan);
  if (previous.some(addr => !addr.dynamic)) throw Error('WAN already has a static IPv4 address');
  write(dir + '/dnsmasq.conf', sys.prepareDHCP ? sys.prepareDHCP(plan) : plan.dnsmasq);
  execute('dnsmasq', '--test', '--conf-file=' + dir + '/dnsmasq.conf');
  if (previous.length && !netplan.network.ethernets[wan].dhcp4)
    throw Error('Static WAN requires an unaddressed interface');
  write(overlay, JSON.stringify(netplan));
  remember(['restore', lan, wan, config.interface.phy[lan].ipv4, config.interface.phy[wan].ipv4 || null, previous.length > 0]);
  execute('netplan', 'generate');
  execute('netplan', 'apply');
  const subnet = new Address4(network);
  let gateway;
  for (let i = 0; i < 20; i++) {
    gateway = ip('route', 'show', 'default', 'dev', wan)[0]?.gateway;
    if (gateway && addresses(lan).some(a => a.local === plan.gateway)) break;
    gateway = null;
    execute('sleep', '1');
  }
  // A previously confirmed router may boot with its primary cable unplugged.
  // Keep the primary role and its guard, even when the backup supplies the route.
  let standby=false;
  if (!gateway && sys.standby?.primary===wan && addresses(lan).some(a=>a.local===plan.gateway)) {
    const {name,mac}=sys.standby;
    if (require('./standby').nameOK(name) && name!==wan && name!==lan &&
        ip('link','show','dev',name)[0]?.address===mac &&
        ip('route','show','default','dev',name)[0]?.gateway) {
      const alternate=addresses(name);
      if (alternate.length===1) {
        const remote=new Address4(alternate[0].local+'/'+alternate[0].prefixlen);
        standby=!remote.isInSubnet(subnet) && !subnet.isInSubnet(remote);
      }
    }
  }
  if (!gateway && !standby) throw Error('WAN default route or LAN address unavailable');
  const upstream = addresses(wan);
  if ((!standby && !upstream.length) || upstream.some(a => {
    const remote = new Address4(a.local + '/' + a.prefixlen);
    return remote.isInSubnet(subnet) || subnet.isInSubnet(remote);
  })) throw Error('WAN missing or overlaps LAN');
  // Install an isolated chain before enabling forwarding. Leave other tables intact.
  function rule(table, op, chain, ...args) {
    const base = ['iptables', '-w', '5', '-t', table];
    execute(...base, op, chain, ...args);
    remember([...base, op === '-N' ? '-X' : '-D', chain, ...args]);
  }
  // The local policy service replaces the guard atomically after network setup.
  // Keep forwarding closed until the initial policy transaction succeeds.
  rule('filter', '-N', 'FIREWALLA_POLICY');
  remember(['iptables', '-w', '5', '-t', 'filter', '-F', 'FIREWALLA_POLICY']);
  execute('iptables', '-w', '5', '-t', 'filter', '-A', 'FIREWALLA_POLICY', '-j', 'DROP');
  rule('filter', '-N', 'FIREWALLA_FWD');
  for (const args of forwarding(plan)) rule('filter', '-A', 'FIREWALLA_FWD', ...args);
  rule('filter', '-I', 'FORWARD', '-j', 'FIREWALLA_FWD');
  rule('nat', '-A', 'POSTROUTING', ...nat);
  sys.prepareVpn?.();
  remember(['sysctl', '-w', 'net.ipv4.ip_forward=0']);
  execute('sysctl', '-w', 'net.ipv4.ip_forward=1');
  return {wan, lan, gateway};
}

function rollback(actions, execute, restore) {
  const failed = [];
  for (const action of actions.slice().reverse()) {
    try {
      if (action[0] === 'restore') restore(...action.slice(1));
      else execute(...action);
    } catch (err) {
      console.error(err.message);
      failed.unshift(action);
      // Never dismantle the guard chain while we still own live forwarding.
      if (action[0] === 'sysctl') return actions;
    }
  }
  return failed;
}

function down() {
  try { require('../../standalone/blocked').cleanup((...args)=>run('iptables','-w','5',...args)); }
  catch (err) { console.error('Forwarding log cleanup:',err.message); }
  require('../../standalone/wireguard').lifecycle(false);
  try {require('../../standalone/vpn-routing').cleanup();}
  catch(err) {console.error('VPN routing cleanup failed:',err.message);}
  if (fs.existsSync(dir+'/ipv6-files.json')) require('../../standalone/ipv6').cleanup();
  if (fs.existsSync(dir+'/nat.json')) {
    try { require('../../standalone/nat').lifecycle(false); }
    catch (err) { console.error('NAT cleanup failed:',err.message); }
  }
  if (fs.existsSync('/etc/firewalla/addressing.json')) require('../../standalone/addressing').lifecycle(false);
  // Keep inbound blocks until port forwards have been dismantled.
  require('../../standalone/geo-inbound').cleanup();
  for (const file of ['active.json', 'pending.json', 'dnsmasq.conf', 'policies.json'])
    fs.rmSync(dir + '/' + file, {force:true});
  if (!fs.existsSync(journal)) return;
  const failed = rollback(JSON.parse(read(journal)), run, (lan, wan, lanAddress, wanAddress, existingWan) => {
    fs.rmSync(overlay, {force:true});
    // Only remove addresses assigned by this profile on previously empty NICs.
    const remove = (name, cidr) => {
      if (!fs.existsSync('/sys/class/net/' + name)) return;
      const [link] = JSON.parse(run('ip', '-j', '-4', 'address', 'show', 'dev', name));
      for (const addr of link?.addr_info || []) {
        const current = addr.local + '/' + addr.prefixlen;
        if (cidr ? current === cidr : addr.dynamic)
          run('ip', '-4', 'address', 'del', current, 'dev', name);
      }
    };
    try {
      remove(lan, lanAddress);
      if (!existingWan) remove(wan, wanAddress);
    } finally {
      run('netplan', 'apply');
    }
  });
  save(journal, failed);
  if (failed.length) throw Error('Incomplete rollback, inspect ' + journal);
}

async function main(action) {
  if (process.platform !== 'linux' || process.getuid() !== 0) throw Error('Ubuntu root helper only');
  if (action === 'down') return down();
  if (action === 'up') {
    if (fs.existsSync(overlay) || (fs.existsSync(journal) && JSON.parse(read(journal)).length))
      throw Error('Previous network state still exists');
    fs.mkdirSync('/run/netplan', {recursive:true});
    const text = read(profile);
    const actions = [];
    const confirmed='/etc/firewalla/confirmed', backup='/etc/firewalla/standby.json';
    if (fs.existsSync('/etc/firewalla/ipv6.json') && fs.existsSync(confirmed) &&
        read(confirmed).trim()===createHash('sha256').update(text).digest('hex')) {
      try { require('../../standalone/ipv6').prepare(); }
      catch (err) { console.error('IPv6 inactive:',err.message); }
    }
    const active = apply(JSON.parse(text), {
      standby:fs.existsSync(backup) && fs.existsSync(confirmed) &&
        read(confirmed).trim()===createHash('sha256').update(text).digest('hex') ? JSON.parse(read(backup)) : null,
      prepareVpn:require('../../standalone/vpn-routing').prepare,
      prepareDHCP:require('../../standalone/addressing').prepare,
      execute:run,
      write:(file, data) => fs.writeFileSync(file, data, {mode:0o600, flag:'wx'}),
      remember:action => { actions.push(action); save(journal, actions); }
    });
    active.id = createHash('sha256').update(text).digest('hex');
    fs.writeFileSync(dir + '/pending.json', JSON.stringify(active));
  } else if (action === 'wait') {
    fs.renameSync(dir + '/pending.json', dir + '/active.json');
    const {id} = JSON.parse(read(dir + '/active.json'));
    for (let i = 0; i < 120; i++) {
      if (fs.existsSync('/etc/firewalla/confirmed') && read('/etc/firewalla/confirmed').trim() === id) return;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    throw Error('Network trial expired');
  } else if (action === 'confirm') {
    const {id} = JSON.parse(read(dir + '/active.json'));
    fs.writeFileSync('/etc/firewalla/confirmed', id + '\n', {mode:0o600});
  } else throw Error('Unknown network action');
}

module.exports = {apply, rollback, forwarding};
if (require.main === module) main(process.argv[2]).catch(err => {console.error(err.message); process.exitCode = 1;});
