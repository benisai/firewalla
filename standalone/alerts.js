'use strict';

const {DatabaseSync} = require('node:sqlite');
const {AlarmCore,sameQuarantine} = require('../alarm/AlarmCore');
const intel=require('./protect');
const isMac = require('../net2/isMacAddress');

// Consume existing observations only. Never run probes or modify enforcement.
function observe(previous, snapshot, now) {
  const state = {...previous}, events = [];
  function emit(type,title,device,fields={}) {
    events.push(new AlarmCore(type,now/1000,device,{title,...fields}));
  }
  function health(key,label,healthy) {
    const before = state[key];
    if (healthy) {
      if (before === 3) emit('LOCAL_RECOVERY',label+' recovered',label);
      state[key] = 0;
    } else if (before !== 3) {
      state[key] = (before || 0)+1;
      if (state[key] === 3) emit('LOCAL_OUTAGE',label+' unavailable',label);
    }
  }
  const fresh = Number.isFinite(snapshot?.observedAt) && Math.abs(now-snapshot.observedAt)<=45000;
  health('main','FireMain observations',fresh);
  if (!fresh) return {state,events};
  if (snapshot.zeek || state.zeek !== undefined)
    health('zeek','Zeek monitoring',snapshot.zeek?.state==='running');

  const policy = snapshot.policies;
  if (snapshot.quotaUsage) {
    const levels={};
    for (const row of snapshot.quotaUsage) {
      const {scope,end,level,usage,limit,percentage}=row;
      if (percentage<0.8) continue;
      const key=scope+':'+end+':'+limit;
      levels[key]=level;
      if (state.quotaLevels?.[key]===level) continue;
      const label=policy?.groups?.items.find(g=>'tag:'+g.uid===scope)?.name || scope;
      emit('ALARM_OVER_DATA_PLAN_USAGE',label+' · '+row.period+' data quota '+
        (level==='over'?'reached':level*10+'% used'),label,{'p.alarm.level':level,
        'p.percentage':(percentage*100).toFixed(2)+'%','p.totalUsage':usage,'p.planUsage':limit,
        'p.quota.scope':scope,'p.quota.endts':end/1000});
    }
    state.quotaLevels=levels;
  }
  const devices = new Map((snapshot.devices || []).map(d=>[d.mac,d]));
  const known = new Set(state.known || []);
  const isolated = policy ? [...new Set([...(policy.auto?.pending || []),...(policy.quarantined || [])])] : state.isolated || [];
  const blocked = policy?.blocked || state.blocked || [];
  const pending = new Set(policy?.auto?.pending || []);
  const changed = new Set();
  function notify(mac,type,title,fields={}) {
    const d=devices.get(mac);
    const name=String(d?.name || d?.bname || mac).slice(0,64);
    emit(type,title,name,{'p.device.mac':mac,'p.device.name':name,'p.device.ip':d?.ipv4Addr || d?.ipv4,...fields});
  }
  if (snapshot.scans) require('./intrusion').observe(state,snapshot,now,notify);
  if (policy && snapshot.threatBatch)
    state.threats=intel.detect(policy.protect||intel.empty,snapshot.threatBatch,snapshot.devices||[],now,state.threats,notify);
  if (policy) {
    const prior = new Set(state.isolated || []);
    for (const mac of new Set([...prior,...isolated])) {
      if (!isMac(mac)) continue;
      const flags={'p.quarantine':Number(isolated.includes(mac))};
      if (sameQuarantine(flags,{'p.quarantine':Number(prior.has(mac))})) continue;
      if (state.isolated || pending.has(mac))
        notify(mac,flags['p.quarantine']?'ALARM_NEW_DEVICE':'LOCAL_RELEASE',
          pending.has(mac)?'Approval required':flags['p.quarantine']?'Device quarantined':'Quarantine lifted',flags);
      changed.add(mac);
      known.add(mac);
    }
    if (state.blocked) {
      for (const mac of new Set([...state.blocked,...blocked])) {
        if (isMac(mac) && blocked.includes(mac)!==state.blocked.includes(mac))
          notify(mac,'LOCAL_INTERNET',blocked.includes(mac)?'Internet blocked':'Internet unblocked');
      }
    }
    state.isolated=isolated;
    state.blocked=blocked;
  }
  if (snapshot.interfaces?.some(i=>i.type==='lan' && i.subnet)) {
    if (!state.known) for (const d of snapshot.offlineDevices || []) known.add(d.mac);
    for (const mac of devices.keys()) {
      if (!isMac(mac)) continue;
      if (state.known && !known.has(mac) && !changed.has(mac))
        notify(mac,'ALARM_NEW_DEVICE','New device',{'p.quarantine':0});
      known.delete(mac);
      known.add(mac);
    }
    state.known=[...known].slice(-4096);
  }
  return {state,events};
}

function openAlerts(file) {
  const db=new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS alerts(id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT, seen INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS checkpoint(id INTEGER PRIMARY KEY, data TEXT);`);
  const insert=db.prepare('INSERT INTO alerts(event) VALUES (?)');
  function collect(snapshot,now=Date.now()) {
    const old=db.prepare('SELECT data FROM checkpoint WHERE id=1').get()?.data;
    const {state,events}=observe(JSON.parse(old || '{}'),snapshot,now);
    const data=JSON.stringify(state);
    if (data===old && !events.length) return;
    db.exec('BEGIN');
    try {
      for (const event of events.slice(-500)) insert.run(JSON.stringify(event));
      db.exec('DELETE FROM alerts WHERE id <= (SELECT id FROM alerts ORDER BY id DESC LIMIT 1 OFFSET 500)');
      db.prepare('INSERT OR REPLACE INTO checkpoint VALUES(1,?)').run(data);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
  }
  function list() {
    return db.prepare('SELECT * FROM alerts ORDER BY id DESC').all()
      .map(r=>({...JSON.parse(r.event),aid:r.id,read:!!r.seen}));
  }
  function mark(id,through) {
    db.prepare(through?'UPDATE alerts SET seen=1 WHERE id<=?':'UPDATE alerts SET seen=1 WHERE id=?').run(id);
  }
  return {collect,list,mark,close:()=>db.close()};
}
module.exports={observe,openAlerts};
