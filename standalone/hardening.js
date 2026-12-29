'use strict';

const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {isIPv4} = require('node:net');
const {Rule} = require('../net2/Iptables');
const {render} = require('../firerouter/core/ubuntu');

const dir = '/run/firewalla-hardening/';
const config = '/etc/firewalla/hardening.json';
const read = path => fs.readFileSync(path, 'utf8');
const save = (path, value) => {
  fs.writeFileSync(path + '.new', JSON.stringify(value), {mode:0o600});
  fs.renameSync(path + '.new', path);
};
const hash = data => createHash('sha256').update(data).digest('hex');
const hooks = {
  iptables: {INPUT:'FIREWALLA_IN'},
  ip6tables: {INPUT:'FIREWALLA6_IN', FORWARD:'FIREWALLA6_FWD'}
};

function management(connection) {
  if (connection && typeof connection === 'object') {
    const {client,port} = connection;
    if (!isIPv4(client) || typeof port !== 'string' || !/^[1-9]\d{0,4}$/.test(port) || +port > 65535)
      throw Error('Invalid administrator address or SSH port');
    return {client,port};
  }
  const parts = (connection || '').split(' ');
  const [client, source, server, port] = parts;
  const validPort = p => /^[1-9]\d{0,4}$/.test(p) && +p <= 65535;
  if (parts.length !== 4 || !isIPv4(client) || !isIPv4(server) ||
      !validPort(source) || !validPort(port))
    throw Error('Pass "$SSH_CONNECTION" from an IPv4 SSH session on the WAN');
  return {client, server, port};
}

function secondSession(first, next) {
  const a = management(first), b = management(next);
  return first !== next && a.client === b.client && a.server === b.server && a.port === b.port;
}

// Adapt FR_INPUT in firerouter/scripts/prepare_network_env.sh. RETURN keeps
// downstream host restrictions in force. Never replace a built-in policy.
function rules(profile, connection, tool) {
  const {wan, lan, network, gateway} = render(profile);
  const {client, port} = management(connection);
  const {INPUT, FORWARD} = hooks[tool];
  const lines = [];
  const rule = () => new Rule().fam(FORWARD ? 6 : 4).chn(INPUT);
  const add = (r, target = 'RETURN') => lines.push('-A ' + r.jmp(target).essential());
  const state = s => rule().mdl('conntrack', '--ctstate ' + s);
  const dhcp = (iface, from, to) => add(rule().iif(iface).pro('udp')
    .mdl('udp', '--sport ' + from + ' --dport ' + to));
  add(rule().iif('lo'));
  if (FORWARD) {
    dhcp(wan, 547, 546);
    for (const type of ['neighbour-solicitation','neighbour-advertisement'])
      add(rule().icmp6(type).mdl('hl', '--hl-eq 255'));
    add(rule().iif(wan).src('fe80::/10').icmp6('router-advertisement').mdl('hl', '--hl-eq 255'));
    add(rule().pro('ipv6-icmp').mdl('icmp6','--icmpv6-type 130').mdl('hl','--hl-eq 1'));
    for (const type of [1,2,3,4])
      add(rule().pro('ipv6-icmp').mdl('icmp6', '--icmpv6-type ' + type));
    // Do not let tracked redirects or LAN advertisements through.
    add(rule().icmp6('echo-reply').mdl('conntrack','--ctstate ESTABLISHED'));
    add(rule().pro('ipv6-icmp'), 'DROP');
    add(rule().chn(FORWARD), 'DROP');
  } else {
    dhcp(wan, 67, 68);
    dhcp(lan, 68, 67);
    add(rule().iif(wan).src(network), 'DROP');
  }
  add(state('INVALID'), 'DROP');
  add(state('ESTABLISHED,RELATED'));
  if (!FORWARD) {
    add(state('NEW').iif(wan).src(client).pro('tcp').dport(port));
    for (const proto of ['udp','tcp'])
      add(rule().iif(lan).src(network).dst(gateway).pro(proto).dport('53'));
    add(rule().iif(lan).src(network).dst(gateway).pro('icmp')
      .mdl('icmp','--icmp-type echo-request').mdl('limit','--limit 10/sec'));
  }
  add(rule(), 'DROP');
  return lines;
}

function transaction(tool, lines) {
  const commands = ['*filter'];
  const entries = Object.entries(hooks[tool]);
  if (lines) {
    for (const [,chain] of entries) commands.push(':' + chain + ' - [0:0]');
    commands.push(...lines);
    for (const [hook,chain] of entries) commands.push('-I ' + hook + ' 1 -j ' + chain);
  } else {
    for (const [hook,chain] of entries)
      commands.push('-D ' + hook + ' -j ' + chain, '-F ' + chain, '-X ' + chain);
  }
  return commands.join('\n') + '\nCOMMIT\n';
}

const execute = (cmd, args, input) => execFileSync('/usr/sbin/' + cmd, args,
  {input, encoding:'utf8', timeout:15000});
function restore(tool, lines, test, run) {
  run(tool + '-restore', ['--wait','5','--noflush',...(test ? ['--test'] : [])],
    transaction(tool, lines));
}

function apply(plan, remember, run = execute) {
  for (const [tool, lines] of Object.entries(plan)) {
    const existing = run(tool, ['-w','5','-S']).split('\n');
    for (const name of Object.values(hooks[tool]))
      if (existing.includes('-N ' + name)) throw Error('Reserved chain exists: ' + name);
    restore(tool, lines, true, run);
  }
  for (const [tool, lines] of Object.entries(plan)) {
    remember(tool);
    restore(tool, lines, false, run);
  }
}

function down(run = execute, journal = dir) {
  const errors = [];
  for (const tool of Object.keys(hooks)) {
    if (!fs.existsSync(journal + tool)) continue;
    try {
      const existing = run(tool, ['-w','5','-S']).split('\n');
      if (Object.values(hooks[tool]).some(name => existing.includes('-N ' + name)))
        restore(tool, null, false, run);
      fs.unlinkSync(journal + tool);
    } catch (err) { errors.push(err.message); }
  }
  if (errors.length) throw Error(errors.join('\n'));
}

async function main(action, connection) {
  if (process.platform !== 'linux' || process.getuid() !== 0) throw Error('Ubuntu root helper only');
  if (action === 'down') return down();
  const text = read('/etc/firewalla/network.json');
  const profile = JSON.parse(text);
  const {wan} = render(profile);
  if (action === 'prepare' || action === 'confirm') {
    const {client, server} = management(connection);
    const ip = (...args) => JSON.parse(execFileSync('ip',['-j','-4',...args]));
    if (hash(text) !== read('/etc/firewalla/confirmed').trim() ||
        hash(text) !== JSON.parse(read('/run/firewalla-network/active.json')).id ||
        ip('route','get',client)[0]?.dev !== wan ||
        !ip('addr','show','dev',wan)[0]?.addr_info.some(a => a.local === server))
      throw Error('Expected a confirmed router and SSH via ' + wan);
    if (action === 'prepare') {
      save(config, {connection, profile:hash(text)});
      return;
    }
  }
  const settings = action === 'wizard' ?
    {connection:JSON.parse(read(connection)),profile:hash(text)} : JSON.parse(read(config));
  if (settings.profile !== hash(text)) throw Error('Network profile changed');
  const plan = Object.fromEntries(['ip6tables','iptables'].map(tool =>
    [tool, rules(profile, settings.connection, tool)]));
  const id = hash(JSON.stringify(plan));
  if (action === 'selftest' || action === 'wizard') {
    // Installer runs this in a disposable Linux network namespace.
    if (fs.readlinkSync('/proc/self/ns/net') === fs.readlinkSync('/proc/1/ns/net'))
      throw Error('Isolated network namespace required');
    const journal = fs.mkdtempSync('/run/firewalla-check.') + '/';
    try {
      apply(plan, tool => fs.writeFileSync(journal + tool, id));
      for (const [tool, chains] of Object.entries(hooks))
        for (const [hook, chain] of Object.entries(chains))
          execute(tool, ['-C',hook,'-j',chain]);
      down(execute, journal);
      for (const tool of Object.keys(hooks))
        if (execute(tool, ['-S']).includes('FIREWALLA')) throw Error('Rollback check failed');
    } finally {
      fs.rmSync(journal, {recursive:true});
    }
    if (action === 'wizard') save(config, {...settings,approved:id});
    return;
  }
  if (action === 'confirm') {
    if (!secondSession(settings.connection, connection) || read(dir + 'pending') !== id) throw Error('Open a second independent SSH connection from the same host');
    save(config, {...settings, approved:id});
    return;
  }
  if (action !== 'up') throw Error('Unknown firewall action');
  fs.rmSync(dir + 'pending', {force:true});
  if (settings.approved && settings.approved !== id) throw Error('Firewall plan changed');
  apply(plan, tool => fs.writeFileSync(dir + tool, id, {flag:'wx'}));
  if (settings.approved === id) return;
  fs.writeFileSync(dir + 'pending', id);
  try {
    for (let i = 0; i < 180; i++) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (JSON.parse(read(config)).approved === id) return;
    }
    throw Error('Firewall trial expired');
  } finally {
    fs.rmSync(dir + 'pending', {force:true});
  }
}

module.exports = {rules, management, secondSession, transaction, apply, down};
if (require.main === module) main(process.argv[2], process.argv[3]).catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
