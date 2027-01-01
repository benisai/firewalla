'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {execFileSync,spawnSync} = require('node:child_process');
const {render} = require(process.cwd()+'/firerouter/core/ubuntu');
const {rules} = require(process.cwd()+'/standalone/hardening');

function directory(t) {
  const dir = fs.mkdtempSync(require('node:os').tmpdir()+'/wizard-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

function wizard(t,answers,ssh='10.0.0.103 45678 10.0.5.252 22',saved=null) {
  const dir = directory(t);
  const program = `
import sys, json
from unittest.mock import patch
from pathlib import Path
sys.path.insert(0,'standalone')
import wizard
values=iter(['short','abcdefgh','mismatch',' 8chars!',' 8chars!'])
wizard.getpass.getpass=lambda prompt:next(values)
wan = {'ifname':'enp4s0','address':'aa','link_type':'ether','addr_info':[{'family':'inet','dynamic':True,'local':'10.0.5.252'}]}
lan = {'ifname':'enp5s0','address':'bb','link_type':'ether','addr_info':[]}
wizard.query = lambda *args: [{'dst':'default','dev':'enp4s0'},{'dst':'10.0.5.0/24'}]
wizard.subprocess.check_output = lambda *args: json.dumps([wan,lan])
with patch.object(Path,'exists',lambda path:path.name=='device' or (path.name=='admin.sha256' and sys.argv[3]!='null')):
    wizard.main(Path(sys.argv[1]),sys.argv[2],sys.argv[3]=='null',json.loads(sys.argv[3]))
`;
  const result = spawnSync('python3',['-IB','-c',program,dir,ssh,JSON.stringify(saved)],{input:answers.join('\n')+'\n',encoding:'utf8'});
  if (answers.at(-1)==='n') {
    assert.match(result.stderr,/Cancelled/);
    assert.deepEqual(fs.readdirSync(dir),[]);
    return;
  }
  assert.equal(result.status,0,result.stderr);
  assert.equal(fs.existsSync(dir+'/owner.hash'),!saved);
  if (!saved) {
    assert.match(result.stdout,/8 to 256/);
    assert.match(result.stdout,/Passwords do not match/);
    assert.doesNotMatch(result.stdout,/8chars!/);
    assert.equal(fs.statSync(dir+'/owner.hash').mode&0o777,0o600);
    assert.match(fs.readFileSync(dir+'/owner.hash','utf8'),/^scrypt-v1:[a-f0-9]{32}:[a-f0-9]{64}\n$/);
  }
  const profile = JSON.parse(fs.readFileSync(dir+'/network.json'));
  const admin = JSON.parse(fs.readFileSync(dir+'/admin.json'));
  const features=JSON.parse(fs.readFileSync(dir+'/features.json'));
  return {features,plan:render(profile),firewall:rules(profile,admin,'iptables'),output:result.stdout};
}

test('SSH defaults render through FireRouter and pin the real administrator',t=>{
  const {plan,firewall} = wizard(t,['','','','y']);
  assert.equal(plan.lan,'enp5s0');
  assert.equal(plan.wan,'enp4s0');
  assert.match(plan.dnsmasq,/10.10.0.100,10.10.0.249,255.255.255.0,86400/);
  assert.match(firewall.join('\n'),/10.0.0.103\/32 -i enp4s0 .*--dport 22/);
});

test('console accepts custom LAN IP and derives DHCP, DNS and NAT after rejecting collisions',t=>{
  const {plan,output} = wizard(t,['2','1','1','2','10.0.0.100','','10.0.5.1','192.168.50.150','192.168.50.9','y'],'');
  assert.match(output,/overlaps/);
  assert.match(output,/reserved for DHCP/);
  assert.equal(plan.network,'192.168.50.0/24');
  assert.match(plan.dnsmasq,/192.168.50.100,192.168.50.249/);
  assert.match(plan.dnsmasq,/enp5s0,6,192.168.50.9/);
  assert.ok(plan.nat.includes(plan.network));
});

test('cancellation writes no settings',t=>wizard(t,['','','','n']));

// Execute the real trial logic against a temporary filesystem and simulated host tools.
function sandbox(t,scenario) {
  const dir = directory(t);
  const src = fs.readFileSync('standalone/safeguard.sh','utf8')
    .replaceAll('"$app/bin/node"','test_node')
    .replace('settings=/etc/firewalla','settings=$PWD')
    .replace('stage=/run/firewalla-setup','stage=$PWD/stage')
    .replaceAll('/proc/sys/kernel/random/boot_id','boot')
    .replace('/proc/sys/net/ipv4/ip_forward','forward')
    .replace('case ${1:-} in',`
systemctl() {
  echo "$*" >> actions
  if [[ "$scenario" == late_reboot && "$1" == enable && "$2" == --now ]]; then
    echo 2 > boot
    trap - EXIT
    exit 77
  fi
}
sync() { :; }
python3() { echo "$*" >> actions; [[ "$scenario" != feature_failure ]]; }
sha256sum() { echo digest; }
unshare() { touch hardening.json; }
test_node() { echo "$*" >> actions; [[ "$scenario" != dns_failure ]]; }
bash() {
  echo "$*" >> actions
  if [[ "$2" == trial ]]; then
    [[ "$scenario" != dns_failure && ( "$scenario" != final_failure || ! -e stage/testing ) ]]
  else
    [[ "$scenario" != failure ]]
  fi
}
sleep() {
  [[ "$1" == 300 && -f "$checkpoint" && -f "$stage/testing" ]] || exit 98
  echo "sleep $1" >> actions
  if [[ "$scenario" == reboot ]]; then echo 2 > boot; trap - EXIT; exit 77; fi
}
case "$1" in`);
  fs.mkdirSync(dir+'/stage');
  for (const file of ['stage/network.json','boot','safeguard-checkpoint','forward','admin.sha256'])
    fs.writeFileSync(dir+'/'+file,'1');
  const run = action=>spawnSync('bash',['-c',src,'mock',action],{cwd:dir,encoding:'utf8',env:{scenario}});
  const has = file=>fs.existsSync(dir+'/'+file);
  const actions = ()=>fs.readFileSync(dir+'/actions','utf8');
  return {run,has,actions};
}

test('timer starts after controls and checks, then enables boot and removes checkpoint',t=>{
  const {run,has,actions} = sandbox(t,'success');
  const result = run('trial');
  assert.equal(result.status,0,result.stderr);
  assert.match(actions(),/--qos[\s\S]*--lan-web[\s\S]*full-install.py activate[\s\S]*sleep 300[\s\S]*enable firewalla-hardening/);
  assert.match(actions(),/firewalla-dns-native[\s\S]*audit.sh trial[\s\S]*sleep 300[\s\S]*audit.sh trial/);
  assert.ok(!has('safeguard-checkpoint') && has('stage/kept'));
  assert.equal(run('recover').status,0);
  assert.ok(has('network.json') && has('trial-saved') && !has('trial-reverted'));
});

test('power interruption leaves durable marker and next boot clears only trial state',t=>{
  const {run,has,actions} = sandbox(t,'reboot');
  assert.equal(run('trial').status,77);
  assert.ok(has('safeguard-checkpoint'));
  assert.equal(run('recover').status,0);
  assert.match(actions(),/disable firewalla-network/);
  for (const name of ['network.json','confirmed','hardening.json','safeguard-checkpoint']) assert.ok(!has(name));
  assert.ok(has('admin.sha256') && has('trial-reverted') && !has('trial-saved'));
});

test('interruption after enabling routing still triggers next-boot recovery',t=>{
  const {run,has,actions}=sandbox(t,'late_reboot');
  assert.equal(run('trial').status,77);
  assert.ok(has('safeguard-checkpoint') && !has('trial-saved'));
  assert.equal(run('recover').status,0);
  assert.match(actions(),/enable firewalla-hardening[\s\S]*disable firewalla-network/);
  assert.ok(has('trial-reverted') && !has('network.json'));
});

test('activation failure rolls back before countdown',t=>{
  const {run,has,actions} = sandbox(t,'failure');
  assert.equal(run('trial').status,1);
  assert.match(actions(),/stop firewalla-network/);
  assert.doesNotMatch(actions(),/sleep 300/);
  assert.ok(!has('network.json'));
});

test('resolver failure rolls back before the safeguard countdown',t=>{
  const {run,has,actions} = sandbox(t,'dns_failure');
  assert.equal(run('trial').status,1);
  assert.match(actions(),/audit.sh trial[\s\S]*stop firewalla-network/);
  assert.doesNotMatch(actions(),/sleep 300/);
  assert.ok(!has('network.json'));
});

test('failed final audit rolls back instead of saving the router',t=>{
  const {run,has,actions}=sandbox(t,'final_failure');
  assert.equal(run('trial').status,1);
  assert.match(actions(),/sleep 300[\s\S]*audit.sh trial[\s\S]*stop firewalla-network/);
  assert.doesNotMatch(actions(),/enable firewalla-hardening/);
  assert.ok(!has('stage/kept') && !has('network.json'));
});

test('one approval installs the full profile and custom settings are collected before approval',t=>{
  const basic=wizard(t,['','','','y']);
  assert.deepEqual(basic.features,{ipsum:true,ads:true,prevent:true,monitor:true,doh:'off',family:false,quarantine:false});
  assert.match(basic.output,/Install now/);
  const choices=wizard(t,['','','','c','n','n','n','y','y','n','quad9','y']);
  assert.deepEqual(choices.features,{ipsum:false,ads:false,prevent:false,monitor:false,doh:'quad9',family:true,quarantine:true});
  assert.match(choices.output,/Approve the AP/);
  const retry=wizard(t,['','','','y'],undefined,choices.features);
  assert.match(retry.output,/Resume installation/);
  assert.deepEqual(retry.features,choices.features);
  const dir=directory(t);
  const script=`
import runpy,sys,json
from pathlib import Path
folder=Path(sys.argv[1])
apply=runpy.run_path('standalone/full-install.py')['apply']
calls=[]
def run(*args): calls.append(args)
basic,custom=map(json.loads,sys.argv[2:])
(folder/'adblock').mkdir()
apply('remember',basic,folder,run)
assert json.loads((folder/'setup-pending.json').read_text())==basic
apply('prepare',basic,folder,run,lambda:'9.9.9.9')
cached=(folder/'adblock/ipsum.json').read_bytes()
(folder/'protect.json').unlink()
apply('prepare',basic,folder,run,lambda:'127.0.0.1')
assert cached==(folder/'adblock/ipsum.json').read_bytes()
calls.pop()
apply('activate',basic,folder,run)
assert calls[0][1:]==('bootstrap',)
assert json.loads(calls[1][-2])==dict(enabled=True,target='1.1.1.1',minutes=5)
calls.clear()
apply('activate',custom,folder,run)
assert [c[1:] for c in calls]==[('doh','quad9'),('family','default','on'),('safeSearch','default','on')]
calls.clear()
apply('prepare',None,folder,run)
apply('activate',None,folder,run)
assert not calls
try: apply('prepare',custom,folder,run)
except ValueError: pass
else: raise Exception('overwrote existing rules')
`;
  execFileSync('python3',['-IB','-c',script,dir,JSON.stringify(basic.features),JSON.stringify(choices.features)]);
  const read=file=>JSON.parse(fs.readFileSync(dir+'/'+file+'.json'));
  assert.equal(require('./intrusion').check(read('intrusion')).mode,'prevent');
  assert.equal(require('./protect').check(read('protect').protect).mode,'block');
  require('./quarantine').check(read('new-devices'));
});

test('feature activation error restores networking before the countdown',t=>{
  const {run,has,actions}=sandbox(t,'feature_failure');
  assert.equal(run('trial').status,1);
  assert.match(actions(),/full-install.py activate[\s\S]*stop firewalla-network/);
  assert.doesNotMatch(actions(),/sleep 300/);
  assert.ok(!has('network.json') && !has('trial-saved'));
});

test('summary tolerates a delayed AP and offline WAN and does not print credentials',t=>{
  const dir=directory(t);
  const output=execFileSync('python3',['-IB','-c',`
import runpy,sys,json,subprocess
from pathlib import Path
folder=Path(sys.argv[1])
p=runpy.run_path('standalone/full-install.py')
(folder/'adblock').mkdir()
(folder/'adblock/servers').write_text('# off')
(folder/'adblock/normal.pending').touch()
(folder/'network.json').write_text(Path('firerouter/network/ubuntu.example.json').read_text())
(folder/'admin.sha256').write_text('private')
(folder/'policies.json').write_text(json.dumps(dict(intrusion=dict(mode='prevent'),protect=dict(mode='block',targets=[]),ipsum=[])))
def offline(*args,**kwargs): raise subprocess.TimeoutExpired('probe',6)
p['report'](folder,folder,offline)
(folder/'leases').write_text('4102444800 aa:bb:cc:dd:ee:ff 10.10.0.110 device *')
def ok(args,**kwargs):
    if args[0].endswith('ping'): assert args[-1]=='10.10.0.110'
    return subprocess.CompletedProcess(args,0)
p['report'](folder,folder,ok)
`,dir],{encoding:'utf8'});
  assert.match(output,/unverified.*leases 0/);
  assert.match(output,/Normal list pending/);
  assert.match(output,/reachable.*leases 1.*Client reply yes/);
  assert.match(output,/no active indicators/);
  assert.doesNotMatch(output,/private/);
});
