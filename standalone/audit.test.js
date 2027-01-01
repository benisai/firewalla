'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {spawnSync,execFileSync}=require('node:child_process');
const path=require('node:path');

// The repository also contains the original appliance. Inspect only the staged tree.
let staged=process.cwd();
test.before(()=>{
  if (fs.existsSync('standalone/stage.sh'))
    staged=execFileSync('bash',['standalone/stage.sh','--sources'],{encoding:'utf8'}).trim();
});
test.after(()=>{
  if (staged!==process.cwd() && path.basename(staged).startsWith('stage.'))
    fs.rmSync(staged,{recursive:true,force:true});
});
test('all packaged systemd entry points exist, including templates and drop-ins',()=>{
  const dir=path.join(staged,'standalone');
  const files=fs.readdirSync(dir).filter(f=>/\.(service|conf|timer|socket)$/.test(f));
  files.push('zeek/firewalla-zeek.service');
  for (const file of files) {
    const unit=fs.readFileSync(path.join(dir,file),'utf8');
    for (const [,name] of unit.matchAll(/\/opt\/firewalla\/([\w@.\/-]+\.(?:js|sh))\b/g))
      assert.ok(fs.statSync(path.join(staged,name)).isFile(),file+' needs '+name);
  }
  assert.ok(fs.statSync(dir+'/adblock.sh').mode&1);
  for (const file of ['bro-heartbeat','bro-long-connection','well-known-server-ports'])
    for (const name of ['main','__load__']) assert.ok(fs.statSync(dir+'/zeek/hooks/'+file+'/'+name+'.zeek').size);
  for (const file of ['encipher','lib/Bone.js','sys/kickstart.js','net2/FWCloudWrapper.js','net2/EncipherTool.js'])
    assert.equal(fs.existsSync(path.join(staged,file)),false,file);
});

test('clean runtime loads the pinned dependencies from an isolated install tree',t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'clean-runtime-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const rev=fs.readFileSync('scripts/NODE_MODULES_REVISION.gold','utf8').trim();
  for (const name of ['alarm','api','control','extension','firerouter','net2','platform','scripts','sensor','standalone','util','vendor_lib'])
    fs.cpSync(path.join(staged,name),path.join(dir,name),{recursive:true,verbatimSymlinks:true,filter:f=>!f.endsWith('/node_modules')});
  fs.mkdirSync(dir+'/.standalone');
  fs.symlinkSync(fs.realpathSync('.standalone/'+rev),dir+'/.standalone/'+rev);
  fs.symlinkSync('../.standalone/'+rev+'/node_modules',dir+'/firerouter/node_modules');
  execFileSync(process.execPath,['--no-addons','standalone/check-runtime.js','full'],
    {cwd:dir,env:{PATH:process.env.PATH,FIREWALLA_STANDALONE:'1',NODE_PATH:dir+'/firerouter/node_modules'},timeout:15000});
});

test('trial audit requires native DNS, boot timers and correct LAN telemetry',()=>{
  const source=fs.readFileSync('standalone/audit.sh','utf8')
    .replaceAll('cd "$app"',':')
    .replaceAll('"$app/bin/node"','test_node')
    .replace('[[ -f /run/firewalla-dns-policy/native ]]','[[ $scenario != marker ]]')
    .replace('$(cat /proc/sys/net/ipv4/ip_forward)','1')
    .replace('case "${1:-}" in',`
systemctl() { echo "$*"; [[ "$*" != "$scenario" ]]; }
iptables() { :; }
ip6tables() { :; }
curl() { echo 401; }
test_node() { [[ "$scenario" != telemetry ]]; }
case "$1" in`);
  function run(scenario) {
    return spawnSync('bash',['-c',source,'test','trial'],{encoding:'utf8',env:{scenario}});
  }
  const ok=run('healthy');
  assert.equal(ok.status,0,ok.stderr);
  assert.match(ok.stdout,/is-enabled --quiet firewalla-dns-native.service/);
  assert.doesNotMatch(ok.stdout,/is-enabled --quiet firewalla-network.service/);
  for (const missing of ['marker','telemetry','is-active --quiet firewalla-dns-native.service',
    'is-enabled --quiet firewalla-schedule.timer','is-active --quiet firewalla@api.service'])
    assert.notEqual(run(missing).status,0,missing);
});

test('clean installer gates the network trial on both DNS installs and the preparation audit',()=>{
  const source=fs.readFileSync(path.join(__dirname,'install-ubuntu.sh'),'utf8');
  const branch=source.slice(source.indexOf('for attempt in {1..30}; do\n  if ready'),source.indexOf("die 'Readiness timeout."));
  assert.ok(branch.includes('launch_trial'));
  const script=`
set -eu
interactive=1
zeek_interface=lan
app=/mock
work=/mock
python3(){ echo "$@"; [[ "$2" != "/mock/standalone/$fail" ]]; }
units=/mock
native=firewalla-dns-native.service
progress(){ :; }
ready(){ :; }
cleanup(){ :; }
activate_zeek(){ echo zeek; }
check_dns_policy(){ :; }
install_adblock(){ echo filters; }
install(){ echo install "$@"; }
bash(){ echo "$@"; [[ "$1" != "/mock/standalone/$fail" ]]; }
systemctl(){ echo "$@"; }
install_updates(){ echo updates; [[ "$fail" != "updates" ]]; }
launch_trial(){ echo trial; }
`+branch;
  const run=fail=>spawnSync('bash',['-c',script],{encoding:'utf8',env:{fail}});
  const ok=run('');
  assert.equal(ok.status,0,ok.stderr);
  assert.match(ok.stdout,/zeek[\s\S]*filters[\s\S]*install-doh.sh clean[\s\S]*native-build.sh[\s\S]*enable firewalla-dns-native.service[\s\S]*audit.sh prepared[\s\S]*updates[\s\S]*trial/);
  for (const name of ['install-doh.sh','native-build.sh','full-install.py','audit.sh','updates']) {
    const failed=run(name);
    assert.notEqual(failed.status,0);
    assert.doesNotMatch(failed.stdout,/^trial$/m);
  }
});
