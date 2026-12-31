'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {tick,allowed,critical}=require(process.cwd()+'/standalone/watchdog');
const [router,main,api,monitor,speed,zeek]=allowed;
function fixture() {
  const units=Object.fromEntries([...allowed,...critical].map(n=>[n,{active:'active',enabled:'enabled',id:'first',exit:0}]));
  const health={api:'401',router:'200',ping:'PONG',ttl:'40',capture:'running'};
  const actions=[];
  let report=null,now=0;
  function exec(cmd,...args) {
    const name=args.at(-1),unit=units[name];
    if(cmd==='redis-cli') return args.includes('ping')?health.ping:health.ttl;
    if(cmd==='curl') return name.includes('8837')?health.router:health.api;
    assert.equal(cmd,'systemctl');
    if(args[0]==='show') return args.includes('--value')?unit.active:
      ['ActiveState='+unit.active,'UnitFileState='+unit.enabled,'InvocationID='+unit.id,'ExecMainStatus='+unit.exit].join('\n');
    if(args[0]==='is-enabled') return unit.enabled;
    assert.equal(args[0],'--no-block');
    assert.ok(allowed.includes(name));
    assert.equal(report.workers[name].history.at(-1),now);
    actions.push(args.slice(1));
    if (health.reject) throw Error('systemd start limit');
    return '';
  }
  function step(n=1,seconds=60) {
    for(let i=0;i<n;i++) {
      now+=seconds;
      tick({now,exec,capture:()=>({state:health.capture}),load:()=>report,
        save:r=>{report=structuredClone(r);},log:()=>{}});
    }
    return report;
  }
  return {units,health,actions,step};
}

test('healthy and transient failures do not trigger a restart, persistent API hangs do',()=>{
  const {step,health,actions}=fixture();
  step(4);
  health.api='000';step(2);health.api='401';step();
  health.api='000';step(2);
  assert.deepEqual(actions,[]);
  step();
  assert.deepEqual(actions,[['try-restart',api]]);
  step(4);
  assert.equal(actions.length,1);
  step(30);
  assert.equal(actions.length,3);
  step(26);
  assert.equal(actions.length,4);
});
test('manual stops, config failures, disabled units and changed invocations are respected',()=>{
  const {step,units,actions}=fixture();
  units[router].active='inactive';
  units[speed].active='failed';units[speed].enabled='disabled';
  units[zeek].active='failed';units[zeek].exit=78;
  units[monitor].active='failed';
  step(2);units[monitor].id='second';step(2);
  assert.deepEqual(actions,[]);
  step();
  assert.deepEqual(actions,[['start',monitor]]);
});
test('critical dependencies are report-only and suppress recovery',()=>{
  const {step,units,health,actions}=fixture();
  for (const unit of critical) units[unit].active='failed';
  health.api='500';health.ttl='-2';
  assert.ok(step(4).warnings.includes('firewalla-hardening.service'));
  for (const unit of critical) units[unit].active='active';
  health.ping='';step(4);
  assert.deepEqual(actions,[]);
  health.ping='PONG';health.api='401';health.router='500';step(3);
  assert.deepEqual(actions,[['try-restart',router]]);
  health.router='200';step(3);
  assert.deepEqual(actions.at(-1),['try-restart',main]);
});
test('stale Zeek and expired snapshots count misses across consecutive samples only',()=>{
  const {step,actions,health}=fixture();
  health.capture='stale';health.ttl='-2';health.reject=true;
  step(2);step(1,200);step();
  assert.deepEqual(actions,[]);
  const report=step();
  assert.deepEqual(actions,[['try-restart',main],['try-restart',zeek]]);
  assert.equal(report.workers[zeek].status,'request failed');
  step(4);
  assert.equal(actions.length,2);
});
test('watchdog serialized with installer and excluded from trial',()=>{
  const unit=fs.readFileSync('standalone/firewalla-watchdog.service','utf8');
  assert.match(unit,/ConditionPathExists=!\/etc\/firewalla\/safeguard-checkpoint/);
  assert.match(unit,/flock -n -E 0 \/run\/firewalla-install.lock/);
  assert.match(unit,/RuntimeDirectoryPreserve=yes/);
  assert.match(fs.readFileSync('standalone/safeguard.sh','utf8'),/sleep 300[\s\S]*enable --now firewalla-watchdog.timer[\s\S]*mv -f "\$checkpoint" "\$settings\/trial-saved"/);
});
