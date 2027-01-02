'use strict';

// Installer smoke test, run inside an isolated network namespace on Ubuntu.
const assert = require('node:assert/strict');
function fullProfile() {
  const fs=require('node:fs');
  const root=__dirname+'/..';
  const rev=fs.readFileSync(root+'/scripts/NODE_MODULES_REVISION.gold','utf8').trim();
  const modules=fs.realpathSync(root+'/.standalone/'+rev+'/node_modules');
  assert.equal(fs.realpathSync(root+'/firerouter/node_modules'),modules);
  assert.equal(process.versions.node.split('.')[0],'24');
  for (const name of require('./bundle-integrity').direct) {
    assert.ok(require.resolve(name).startsWith(modules+'/'),name+' must resolve from the pinned bundle');
  }
  require('redis');
  for (const name of ['adblock-ui','native-dns','dns-policy','adblock-stats','dns-history','subscriptions',
    'family','bypass','doh','lan-web','hardening','backup','policies','groups','custom-rules','apps','geo',
    'qos','alerts','quotas','identity','protect','intrusion','diagnostics','zeek/capture','zeek/probe'])
    require('./'+name);
  require('./zeek/fingerprints').agentHint('Mozilla/5.0');
  const result=require('./diagnostics').trace({mac:'02:00:00:00:00:01',ip:'192.0.2.1',protocol:'tcp',port:443},{},[]);
  assert.equal(result.decision,'pass');
  // These service profiles run without NODE_PATH or the main worker environment.
  require('node:child_process').execFileSync(process.execPath,['--no-addons','-e',
    'for (const n of ["adblock-ui","adblock","lan-web","doh","zeek/capture","zeek/probe"]) require("./standalone/"+n)'],
    {cwd:root,env:{PATH:process.env.PATH},timeout:10000});
}
async function check() {
  assert.equal(process.env.FIREWALLA_STANDALONE,'1');
  const fw = require('../net2/Firewalla');
  const platform = require('../platform/PlatformLoader').getPlatform();
  assert.equal(platform.getName(),'ubuntu');
  assert.equal(require('../firerouter/platform/PlatformLoader').getPlatform(),platform);
  assert.equal(platform.getNetworkStatePath(),'/run/firewalla-network/active.json');
  assert.equal(fw.getUserConfigFolder(),'/etc/firewalla');
  assert.equal(fw.getBoneInfo,undefined);
  const system = require('../net2/SysManager');
  const router = require('../firerouter/core/standalone');
  const addr = cidr=>[{family:'IPv4',cidr,mac:'02:00:00:00:00:01'}];
  const intfNameMap = router.interfaces({
    outside:addr('192.0.2.2/24'),inside:addr('10.10.0.1/24'),spare:addr('198.51.100.1/24')
  },{wan:'outside',lan:'inside',gateway:'192.0.2.1'});
  const view = router.queries(intfNameMap,async path=>path.endsWith('/carrier')?'1':'');
  assert.deepEqual(Object.keys(await view.getWANs()),['outside']);
  assert.deepEqual(Object.keys(await view.getLANs()),['inside']);
  assert.equal((await view.wanLinks()).outside.carrierReady,true);
  const snapshot = await require('../net2/networkInfo')({intfNameMap,mode:'observe',dhcpMode:'dhcp'});
  assert.equal(system.refresh(snapshot).length,3);
  assert.deepEqual(system.getInterfaces().map(i=>i.name),['inside']);
  assert.equal(system.myDefaultGateway(),'192.0.2.1');
  assert.equal(system.myDefaultWanIp(),'192.0.2.2');
  assert.equal(system.myIp(),'10.10.0.1');
  assert.equal(system.getInterfaceViaUUID(intfNameMap.inside.config.meta.uuid).active,true);
  system.refresh([snapshot.find(i=>i.name==='spare')]);
  assert.equal(system.getMonitoringInterfaces().length,0);
  assert.equal(system.myDefaultWanIp(),null);
  assert.equal(system.getInterface('inside'),undefined);
  const {records} = require('./hosts').hostStore(()=>{throw Error('Unexpected Redis request');});
  assert.equal(records.getIPEntryKey('192.0.2.10'),'host:ip4:192.0.2.10');
  assert.equal(records.getIPEntryKey('fe80::1'),'host:ip6:fe80::1');
  const archive = require('./zeek/history').openHistory(':memory:');
  try {
    assert.equal(archive.storage().rows,500000);
    require('../sensor/retentionCore');
    const now = Date.now();
    archive.ingest({rows:[{uid:'check',ts:now/1000,du:0,sh:'192.0.2.1',dh:'192.0.2.2',
      sp:[1234],dp:443,pr:'tcp',ob:10,rb:30}]},{name:'inside',ip_address:'192.0.2.1'},[],now);
    assert.equal(archive.page('self',0,now).summary.daily[0].download,30);
  } finally { archive.close(); }
  require('./vlans');
  require('./addressing');
  require('./nat');
  require('./ipv6');
  require('./local-dns');
  require('./wireguard');
  require('./vpn-routing');
  require('./openvpn');
  require('./standby');
  require('./services');
  require('./path-audit');
  require('./network-recovery');
  require('./policy-routing');
  require('./main');
  require('./monitor');
  require('./speed');
  require('../api/app-local');
  if (process.argv[2]==='full') fullProfile();
  assert.deepEqual(Object.keys(require.cache).filter(path=>
    /\/(encipher\/|lib\/Bone\.js|sys\/kickstart\.js|net2\/(FWCloudWrapper|EncipherTool|config)\.js)/i.test(path)),[]);
}
if (require.main === module) check().catch(error=>{ console.error(error); process.exitCode=1; });
module.exports = check;
