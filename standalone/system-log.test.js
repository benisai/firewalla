'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {monitor,serviceLog,parseUnits}=require('./system-log');

test('systemd report accepts only watchdog units, state and restart counters',()=>{
  const rows=parseUnits('Id=firewalla@router.service\nLoadState=loaded\nActiveState=active\nNRestarts=2\nEnvironment=secret\n\n'+
    'Id=other.service\nActiveState=failed\n\nId=firewalla-zeek.service\nLoadState=not-found\nActiveState=inactive');
  assert.deepEqual(rows[0],{name:'firewalla@router.service',state:'active',restarts:2});
  assert.equal(rows.find(r=>r.name==='firewalla-zeek.service').state,'not installed');
  assert.doesNotMatch(JSON.stringify(rows),/secret|other.service/);
});

test('service log coalesces checks, records restarts, tolerates failure and expires old entries',async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const log=serviceLog(db);
  let calls=0,now=100000;
  const sample=monitor(log,async()=>{
    if (++calls===3) throw Error('not available');
    return [{name:'firewalla@api.service',state:'active',restarts:calls}];
  },()=>now);
  await Promise.all([sample(),sample()]);
  await sample();
  assert.equal(calls,1);
  now+=30000;
  await sample();
  assert.equal(log.list(now).length,2);
  now+=30000;
  assert.deepEqual((await sample()).rows,[]);
  for (let n=0;n<1005;n++) log.record([{name:'firewalla@api.service',state:'active',restarts:n}],++now);
  assert.equal(log.list(now).length,1000);
  now+=8*86400000;
  log.record([],now);
  assert.equal(db.prepare('SELECT count(*) AS n FROM service_log').get().n,0);
});

test('diagnostic entries survive an alert database reopen',t=>{
  const fs=require('node:fs');
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/system-log-');
  const {openAlerts}=require('./alerts');
  let alerts=openAlerts(dir+'/alerts.sqlite');
  t.after(()=>{alerts.close();fs.rmSync(dir,{recursive:true});});
  const now=Date.now(),row={name:'firewalla@main.service',state:'failed',restarts:1};
  alerts.services.record([row],now);
  alerts.close();
  alerts=openAlerts(dir+'/alerts.sqlite');
  assert.deepEqual({...alerts.services.list(now)[0]},{...row,at:now});
  assert.deepEqual(alerts.list(),[]);
});
