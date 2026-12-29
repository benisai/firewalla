'use strict';

// Filter only the dedicated LAN port. The bridge at the AP is outside this host.
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const isMac = require('../net2/isMacAddress');
const table = 'netdev firewalla_quarantine';
const dir = '/run/firewalla-network/';
const owner = dir + 'quarantine-owner';
const nft = (args,input) => execFileSync('/usr/sbin/nft',args,{input,encoding:'utf8',timeout:5000});

function validate(macs,limit=512) {
  if (!Array.isArray(macs) || macs.length > limit || new Set(macs).size !== macs.length ||
      !macs.every(m => typeof m === 'string' && isMac(m) && m === m.toUpperCase() &&
        !(parseInt(m,16) & 1) && m !== '00:00:00:00:00:00'))
    throw Error('Invalid quarantine list');
}

// Follow NewDeviceTagSensor's kernel-first exemption and undecided-device model.
// Learn MACs before DHCP. An independent final DROP still applies if learning fails.
const defaults = {enabled:false,approved:[],pending:[]};
function check(auto) {
  if (typeof auto.enabled !== 'boolean') throw Error('Invalid automatic quarantine setting');
  validate(auto.approved,4096);
  validate(auto.pending);
  if (auto.pending.some(mac => auto.approved.includes(mac))) throw Error('Conflicting device state');
}

function seen(run=nft) {
  const data = JSON.parse(run(['-j','list','set','netdev','firewalla_quarantine','fw_pending']));
  const set = data.nftables.find(item => item.set?.name === 'fw_pending')?.set;
  if (!set) throw Error('Missing discovery set');
  return (set.elem || []).map(e => typeof e === 'string' ? e : e.elem?.val)
    .filter(m => typeof m === 'string' && isMac(m) && !(parseInt(m,16)&1) && m !== '00:00:00:00:00:00')
    .map(m => m.toUpperCase());
}

function batch(lan,macs,existing,auto=defaults) {
  validate(macs);
  check(auto);
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(lan) || typeof lan !== 'string' || lan === 'lo')
    throw Error('Invalid LAN port');
  const commands = [];
  const denied = [...new Set([...macs,...(auto.enabled ? [] : auto.pending)])];
  if (existing) commands.push('delete table '+table);
  if (denied.length || auto.enabled) {
    commands.push('create table '+table);
    function addSet(name,values) {
      commands.push('add set '+table+' '+name+' { type ether_addr; }');
      if (values.length) commands.push('add element '+table+' '+name+' { '+values.join(', ')+' }');
    }
    if (denied.length) addSet('fw_quarantine_macs',denied);
    if (auto.enabled) {
      addSet('fw_approved',auto.approved);
      commands.push('add set '+table+' fw_pending { type ether_addr; flags dynamic,timeout; timeout 1h; size 512; }');
    }
    for (const [hook,field] of [['ingress','saddr'],['egress','daddr']]) {
      commands.push('add chain '+table+' '+hook+'_mac { type filter hook '+hook+
        ' device "'+lan+'" priority -100; policy accept; }');
      const rule = 'add rule '+table+' '+hook+'_mac ';
      if (denied.length) commands.push(rule+'ether '+field+' @fw_quarantine_macs counter drop');
      if (auto.enabled) {
        // Preserve broadcast and multicast delivery to existing LAN clients.
        if (hook === 'egress') commands.push(rule+'@ll,0,8 & 0x01 == 0x01 accept');
        commands.push(rule+'ether '+field+' @fw_approved accept');
        if (hook === 'ingress') commands.push(rule+'add @fw_pending { ether saddr }');
        commands.push(rule+'counter drop');
      }
    }
  }
  return commands.join('\n')+'\n';
}

function commit(input,run=nft) {
  run(['--check','-f','-'],input);
  run(['-f','-'],input);
}

function enforce(macs,action,auto=defaults) {
  check(auto);
  const required = macs.length || auto.enabled || auto.pending.length;
  validate(macs);
  if (!required && !fs.existsSync(owner)) return;
  const exists = nft(['list','tables']).split('\n').includes('table '+table);
  if (exists && !fs.existsSync(owner)) throw Error('Reserved quarantine table in use');
  if (!required) {
    if (exists) commit('delete table '+table+'\n');
    fs.rmSync(owner,{force:true});
    return;
  }
  const {lan,wan} = JSON.parse(fs.readFileSync(dir+(action==='init'?'pending':'active')+'.json','utf8'));
  if (!wan || lan === wan) throw Error('LAN role unavailable');
  const input = batch(lan,macs,exists,auto);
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
  commit(batch('testlan',[],true,{enabled:true,approved:['02:00:00:00:00:01'],pending:[]}));
  commit('add element '+table+' fw_pending { 02:00:00:00:00:ab }\n');
  if (!seen().includes('02:00:00:00:00:AB')) throw Error('Cannot read pending MAC addresses');
  // Revocation must also isolate a saved MAC when new-device filtering is off.
  const revoked = '02:00:00:00:00:01';
  commit(batch('testlan',[],true,{enabled:false,approved:[],pending:[revoked]}));
  nft(['get','element','netdev','firewalla_quarantine','fw_quarantine_macs','{',revoked,'}']);
  commit(batch('testlan',[],true));
}

module.exports = {validate,batch,commit,enforce,selftest,defaults,check,seen};
