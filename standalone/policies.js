'use strict';

const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {isIPv4} = require('node:net');
const {Address4} = require('ip-address');
const PolicyCore = require('../alarm/PolicyCore');
const {Rule} = require('../net2/Iptables');
const isMac = require('../net2/isMacAddress');

const chain = 'FIREWALLA_POLICY';
const fields = new Set(['type', 'target', 'action', 'scope', 'seq', 'disabled', 'protocol', 'remotePort']);
const validMac = mac => typeof mac === 'string' && isMac(mac) &&
  !(parseInt(mac.slice(0, 2), 16) & 1) && mac !== '00:00:00:00:00:00';

function normalize(raw, index) {
  const check = (ok, field) => {
    if (!ok) throw Error('Invalid policy ' + (index + 1) + ' (' + field + ')');
  };
  check(raw && Object.getPrototypeOf(raw) === Object.prototype &&
    Object.keys(raw).every(k => fields.has(k)), 'fields');
  const {type, target, action, seq = 2, disabled = false, protocol, remotePort} = raw;
  check(['allow', 'block'].includes(action), 'action');
  check([1, 2, 3].includes(seq) && [true,false,0,1,'0','1'].includes(disabled), 'flags');
  check(protocol === undefined || ['tcp','udp'].includes(protocol), 'protocol');
  check(remotePort === undefined || (protocol && Number.isInteger(remotePort) &&
    remotePort > 0 && remotePort <= 65535), 'remotePort');
  let scope = raw.scope;
  if (type === 'mac') {
    check(scope === undefined && validMac(target), 'device MAC');
    scope = [target];
  } else if (type === 'ip') {
    check(isIPv4(target), 'destination');
  } else {
    check(type === 'net' && typeof target === 'string' &&
      /^[0-9.]+\/(?:[0-9]|[12]\d|3[0-2])$/.test(target) && isIPv4(target.split('/')[0]) &&
      new Address4(target).startAddress().correctForm() === target.split('/')[0], 'destination subnet');
  }
  check(scope === undefined || (Array.isArray(scope) && scope.length > 0 &&
    scope.length <= 128 && scope.every(validMac)), 'scope');
  return Object.assign(new PolicyCore(), {type, target, action, seq, disabled, scope, protocol, remotePort});
}

function compile(input) {
  if (!Array.isArray(input) || input.length > 1024) throw Error('Expected at most 1024 policies');
  const active = input.map(normalize).filter(p => !p.isDisabled()).sort((a,b) => a.priorityCompare(b));
  const lines = ['*filter', '-F ' + chain];
  for (const p of active) {
    for (const mac of p.scope || [null]) {
      const rule = new Rule().chn(chain);
      if (mac) rule.mdl('mac', '--mac-source ' + mac.toUpperCase());
      if (p.type !== 'mac') rule.dst(p.target);
      if (p.protocol) rule.pro(p.protocol);
      if (p.remotePort) rule.dport(String(p.remotePort));
      // RETURN leaves forwarding and connection-state checks in FireRouter's hands.
      rule.jmp(p.isBlockAction() ? 'DROP' : 'RETURN');
      lines.push('-A ' + rule.essential());
    }
  }
  if (lines.length > 4098) throw Error('Too many expanded rules');
  return {count: active.length, rules: lines.length - 2, input: [...lines,'COMMIT',''].join('\n')};
}

function apply(plan, execute = execFileSync) {
  for (const args of [['--test'], []]) {
    execute('/usr/sbin/iptables-restore', ['--wait','5','--noflush',...args],
      {input:plan.input, timeout:10000});
  }
}

function main(action, previewFile) {
  const path = '/etc/firewalla/policies.json';
  const text = action === 'preview' ? fs.readFileSync(previewFile, 'utf8') :
    action === 'init' && !fs.existsSync(path) ? '[]' : fs.readFileSync(path, 'utf8');
  const plan = compile(JSON.parse(text));
  if (action === 'preview') return process.stdout.write(plan.input);
  if (!['init','reload'].includes(action) || process.platform !== 'linux' || process.getuid() !== 0)
    throw Error('Only the Ubuntu networking service can apply policies');
  apply(plan);
  const status = '/run/firewalla-network/policies.json';
  fs.writeFileSync(status + '.new', JSON.stringify({count:plan.count, rules:plan.rules, appliedAt:Date.now()}),
    {mode:0o644});
  fs.renameSync(status + '.new', status);
}

module.exports = {compile, apply};
if (require.main === module) main(process.argv[2], process.argv[3]);
