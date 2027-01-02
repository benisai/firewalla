'use strict';

const {DatabaseSync} = require('node:sqlite');
const {AlarmCore,sameQuarantine} = require('../alarm/AlarmCore');
const intel=require('./protect');
const isMac = require('../net2/isMacAddress');

// Consume existing observations only. Never run probes or modify enforcement.
const insights=require('./insights');
function observe(previous, snapshot, now, prefs, traffic) {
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

  if (require('node:net').isIPv4(snapshot.publicAddress)) {
    if (state.publicAddress&&state.publicAddress!==snapshot.publicAddress)
      emit('ALARM_PUBLIC_IP_CHANGE','Public IPv4 changed from '+state.publicAddress+' to '+snapshot.publicAddress,'Primary WAN');
    state.publicAddress=snapshot.publicAddress;
  }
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
    const link=d?.intf && snapshot.interfaces?.find(i=>i.uuid===d.intf);
    emit(type,title,name,{'p.intf.id':link?.uuid,'p.intf.name':link?.name,'p.device.mac':mac,'p.device.name':name,'p.device.ip':d?.ipv4Addr || d?.ipv4,...fields});
  }
  if (prefs) insights.observe(state,snapshot,now,prefs,traffic,notify);
  if (snapshot.scans) require('./intrusion').observe(state,snapshot,now,notify);
  if (policy && snapshot.threatBatch) {
    const effective=policy.ipsum?.length ? intel.effective(policy.protect,policy.ipsum) : policy.protect||intel.empty;
    state.threats=intel.detect(effective,snapshot.threatBatch,snapshot.devices||[],now,state.threats,notify);
  }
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

// Derive a review priority from the same alarms the local inbox receives.
// A detection alone is never evidence that enforcement took place.
function securityClass(a) {
  switch (a.type) {
    case 'ALARM_INTEL': return ['protect',a['p.severity']==='major'?'high':'review'];
    case 'ALARM_SURICATA_NOTICE': return ['intrusion',a['p.suricata.severity']===1?'high':'review'];
    case 'ALARM_DEVICE_BACK_ONLINE': return ['device','info'];
    case 'ALARM_DEVICE_OFFLINE': return ['device','review'];
    case 'ALARM_LARGE_UPLOAD':
    case 'ALARM_ABNORMAL_BANDWIDTH_USAGE': return ['monitor','review'];
    case 'ALARM_BRO_NOTICE': return ['intrusion','high'];
    case 'ALARM_NEW_DEVICE': return a['p.quarantine']==1?['access','review']:['device','info'];
    case 'LOCAL_RELEASE':
    case 'LOCAL_INTERNET': return ['access','info'];
    case 'LOCAL_OUTAGE': return ['monitor','review'];
    case 'LOCAL_RECOVERY': return ['monitor','info'];
    default: return null;
  }
}
const retention=30*86400000;
function openAlerts(file,eveFile) {
  const db=new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS alerts(id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT, seen INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS checkpoint(id INTEGER PRIMARY KEY, data TEXT);`);
  const insert=db.prepare('INSERT INTO alerts(event) VALUES (?)');
  const migrate=!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='security_events'").get();
  if (migrate) db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE security_events(id INTEGER PRIMARY KEY, at INTEGER, kind TEXT, priority TEXT, event TEXT, search TEXT);
    CREATE INDEX security_time ON security_events(at,id);`);
  const saveEvent=db.prepare('INSERT INTO security_events VALUES(?,?,?,?,?,?)');
  function archive(id,a) {
    const classification=securityClass(a);
    if (!classification||!Number.isFinite(a.timestamp)) return;
    const text=[a.title,a.device,a['p.device.mac'],a['p.device.ip'],a['p.intf.name'],a['p.dest.name'],
      a['p.dest.ip'],a['p.dest.port'],a['p.noticeType']].filter(Boolean).join(' ').toLowerCase();
    saveEvent.run(id,Math.round(a.timestamp*1000),...classification,JSON.stringify(a),text);
  }
  if (migrate) {
    try {
      for (const row of db.prepare('SELECT id,event FROM alerts').all()) archive(row.id,JSON.parse(row.event));
      db.exec('COMMIT');
    } catch(err) {db.exec('ROLLBACK');db.close();throw err;}
  }
  const expire=db.prepare('DELETE FROM security_events WHERE at<?');
  const cap=db.prepare('DELETE FROM security_events WHERE (at,id)<=(SELECT at,id FROM security_events ORDER BY at DESC,id DESC LIMIT 1 OFFSET 10000)');
  const where=` FROM security_events WHERE at BETWEEN ? AND ? AND (?='all' OR kind=?)
    AND (?='' OR instr(search,?)>0)`;
  const summary=db.prepare('SELECT priority,count(*) AS n'+where+' GROUP BY priority');
  const query=db.prepare('SELECT id,at,kind,priority,event'+where+
    " AND (?='all' OR priority=?) AND (at,id)<(?,?) ORDER BY at DESC,id DESC LIMIT 26");
  function timeline({hours='24',kind='all',priority='all',q='',before='',...extra}={},now=Date.now()) {
    if (Object.keys(extra).length||!['1','24','168','720'].includes(hours)||
        !['all','protect','intrusion','device','access','monitor'].includes(kind)||
        !['all','high','review','info'].includes(priority)||typeof q!=='string'||q.length>128||
        (before&&!/^\d{1,16}\.\d{1,16}$/.test(before))) throw RangeError('Invalid timeline filter');
    const cursor=before?before.split('.').map(Number):[now,Number.MAX_SAFE_INTEGER];
    if (!cursor.every(Number.isSafeInteger)) throw RangeError('Invalid cursor');
    const text=q.trim().toLowerCase();
    const args=[now-Number(hours)*3600000,now,kind,kind,text,text];
    const counts={high:0,review:0,info:0};
    for (const row of summary.all(...args)) counts[row.priority]=row.n;
    const rows=query.all(...args,priority,priority,...cursor);
    const next=rows.length>25?rows[24].at+'.'+rows[24].id:null;
    const events=rows.slice(0,25).map(({id,at,kind,priority,event})=>({...JSON.parse(event),aid:id,at,kind,priority}));
    return {events,counts,next};
  }
  const options=insights.settings(db);
  let starting=true;
  function collect(snapshot,now=Date.now(),traffic) {
    const old=db.prepare('SELECT data FROM checkpoint WHERE id=1').get()?.data;
    const prefs=options.prefs(now);
    const checkpoint=JSON.parse(old||'{}');
    if (starting) for (const e of Object.values(checkpoint.presence||{})) e.at=0;
    starting=false;
    const {state,events}=observe(checkpoint,{...snapshot,publicAddress:require('./public-ip').latest().address},now,prefs,traffic);
    events.push(...insights.suricata(state,snapshot,now,eveFile));
    const data=JSON.stringify(state);
    expire.run(now-retention);
    if (data===old && !events.length) return;
    db.exec('BEGIN');
    try {
      for (const event of events) {
        const id=insert.run(JSON.stringify(event)).lastInsertRowid;
        if (insights.muted(prefs,event,now)) db.prepare('INSERT INTO muted VALUES(?)').run(id);
        archive(id,event);
      }
      if (events.length) cap.run();
      db.exec('DELETE FROM alerts WHERE id <= (SELECT id FROM alerts ORDER BY id DESC LIMIT 1 OFFSET 500)');
      db.exec('DELETE FROM muted WHERE id NOT IN (SELECT id FROM alerts)');
      db.prepare('INSERT OR REPLACE INTO checkpoint VALUES(1,?)').run(data);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
  }
  function list() {
    return db.prepare('SELECT * FROM alerts WHERE id NOT IN (SELECT id FROM muted) ORDER BY id DESC').all()
      .map(r=>({...JSON.parse(r.event),aid:r.id,read:!!r.seen}));
  }
  function mark(id,through) {
    db.prepare(through?'UPDATE alerts SET seen=1 WHERE id<=?':'UPDATE alerts SET seen=1 WHERE id=?').run(id);
  }
  return {...options,collect,list,mark,timeline,services:require('./system-log').serviceLog(db),close:()=>db.close()};
}
module.exports={observe,openAlerts};
