'use strict';

// Filter only the dedicated LAN port. The bridge at the AP is outside this host.
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const isMac = require('../net2/isMacAddress');
const table = 'netdev firewalla_quarantine';
const dir = '/run/firewalla-network/';
const owner = dir + 'quarantine-owner';
const nft = (args,input) => execFileSync('/usr/sbin/nft',args,{input,encoding:'utf8',timeout:5000});

function validate(macs) {
  if (!Array.isArray(macs) || macs.length > 512 || new Set(macs).size !== macs.length ||
      !macs.every(m => typeof m === 'string' && isMac(m) && m === m.toUpperCase() &&
        !(parseInt(m,16) & 1) && m !== '00:00:00:00:00:00'))
    throw Error('Invalid quarantine list');
}

function batch(lan,macs,existing) {
  validate(macs);
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(lan) || typeof lan !== 'string' || lan === 'lo')
    throw Error('Invalid LAN port');
  const commands = [];
  if (existing) commands.push('delete table '+table);
  if (macs.length) {
    commands.push('create table '+table,
      'add set '+table+' fw_quarantine_macs { type ether_addr; }',
      'add element '+table+' fw_quarantine_macs { '+macs.join(', ')+' }');
    for (const [hook,field] of [['ingress','saddr'],['egress','daddr']]) {
      commands.push('add chain '+table+' '+hook+'_mac { type filter hook '+hook+
        ' device "'+lan+'" priority -100; policy accept; }',
        'add rule '+table+' '+hook+'_mac ether '+field+' @fw_quarantine_macs counter drop');
    }
  }
  return commands.join('\n')+'\n';
}

function commit(input,run=nft) {
  run(['--check','-f','-'],input);
  run(['-f','-'],input);
}

function enforce(macs,action) {
  validate(macs);
  if (!macs.length && !fs.existsSync(owner)) return;
  const exists = nft(['list','tables']).split('\n').includes('table '+table);
  if (exists && !fs.existsSync(owner)) throw Error('Reserved quarantine table in use');
  if (!macs.length) {
    if (exists) commit('delete table '+table+'\n');
    fs.rmSync(owner,{force:true});
    return;
  }
  const {lan,wan} = JSON.parse(fs.readFileSync(dir+(action==='init'?'pending':'active')+'.json','utf8'));
  if (!wan || lan === wan) throw Error('LAN role unavailable');
  const input = batch(lan,macs,exists);
  commit(input);
  try {
    fs.writeFileSync(owner,lan,{mode:0o600});
  } catch (err) {
    if (!exists) commit('delete table '+table+'\n');
    throw err;
  }
}

function selftest() {
  if (fs.readlinkSync('/proc/self/ns/net') === fs.readlinkSync('/proc/1/ns/net'))
    throw Error('Isolated network namespace required');
  commit(batch('testlan',['02:00:00:00:00:01'],false));
  commit(batch('testlan',['02:00:00:00:00:02'],true));
  commit(batch('testlan',[],true));
}

module.exports = {validate,batch,commit,enforce,selftest};
