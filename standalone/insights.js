'use strict';
const {validate}=require('./quarantine');
const {AlarmCore}=require('../alarm/AlarmCore');
const fs=require('node:fs');
const minute=60000;
function settings(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS preferences(k TEXT PRIMARY KEY,v TEXT);
    CREATE TABLE IF NOT EXISTS muted(id INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY AUTOINCREMENT,mac TEXT,app TEXT,expires INTEGER,UNIQUE(mac,app))`);
  const get=db.prepare('SELECT v FROM preferences WHERE k=?');
  const put=db.prepare('INSERT OR REPLACE INTO preferences VALUES(?,?)');
  const prefs=now=>{
    const p=JSON.parse(get.get('notifications')?.v||'{"devices":{},"exceptions":[]}');
    p.exceptions=p.exceptions.filter(e=>!e.until||e.until>now);
    return p;
  };
  function edit(input,now) {
    const p=prefs(now);
    if (input.device) {
      const {mac,offline,online,upload,bandwidth}=input.device;
      validate([mac]);
      if (![offline,online,upload,bandwidth].every(n=>Number.isInteger(n)&&n>=0)||
        offline>1440||online>1440||upload>1000000||bandwidth>1000000) throw Error('Invalid threshold');
      if (offline||upload||bandwidth) p.devices[mac]={offline,online,upload,bandwidth};
      else delete p.devices[mac];
    } else {
      const {mac,type,duration}=input;
      if (mac!=='*') validate([mac]);
      if (typeof type!=='string'||!/^(\*|[A-Z_0-9]{1,64})$/.test(type)||![-1,0,15,60,1440,10080].includes(duration))
        throw Error('Invalid exception');
      p.exceptions=p.exceptions.filter(e=>e.mac!==mac||e.type!==type);
      if (duration!==-1) p.exceptions.push({mac,type,until:duration?now+duration*minute:0});
    }
    if (Object.keys(p.devices).length>128||p.exceptions.length>128) throw Error('Too many settings');
    put.run('notifications',JSON.stringify(p));
    return p;
  }
  function pending(now) {
    db.prepare('DELETE FROM requests WHERE expires<=?').run(now);
    return db.prepare('SELECT * FROM requests ORDER BY id DESC').all();
  }
  function request(mac,app,now) {
    validate([mac]);
    const rows=pending(now);
    if (rows.length>=128||rows.filter(r=>r.mac===mac).length>=4||!require('./budgets').validApp(app)) throw Error('Request limit');
    db.prepare('INSERT OR IGNORE INTO requests(mac,app,expires) VALUES(?,?,?)').run(mac,app,now+30*minute);
  }
  return {prefs,edit,pending,request,resolve:id=>db.prepare('DELETE FROM requests WHERE id=?').run(id)};
}
function muted(p,event,now) {
  return p.exceptions.some(e=>(!e.until||e.until>now)&&(e.type==='*'||e.type===event.type)&&
    (e.mac==='*'||e.mac===event['p.device.mac']));
}
function observe(state,snapshot,now,prefs,traffic,notify) {
  const devices=new Map(snapshot.devices?.map(d=>[d.mac,d]));
  const valid=Array.isArray(snapshot.devices)&&!snapshot.errors?.length&&snapshot.interfaces?.some(i=>i.type==='lan'&&i.subnet);
  const previous=state.presence||{},next={};
  for (const [mac,cfg] of Object.entries(prefs.devices)) {
    const old=previous[mac],d=devices.get(mac);
    const online=d?.lastActiveTimestamp ? now-d.lastActiveTimestamp*1000<45000 :
      ['recent','online','active'].includes(d?.status);
    // Rebaseline on a collection gap, clock jump or missing LAN.
    const entry=next[mac]=!valid||!old||now-old.at>45000||now<old.at?
      {online,at:now,since:now,upload:old?.upload,bandwidth:old?.bandwidth}: {...old,at:now};
    if (entry.online===online) entry.since=online&&d?.lastActiveTimestamp?
      Math.min(now,d.lastActiveTimestamp*1000):now;
    else if (cfg.offline&&now-entry.since>=(online?cfg.online:cfg.offline)*minute) {
      notify(mac,online?'ALARM_DEVICE_BACK_ONLINE':'ALARM_DEVICE_OFFLINE',online?'Device back online':'Device offline');
      entry.online=online;
      entry.since=now;
    }
    if (!valid||!traffic||(!cfg.upload&&!cfg.bandwidth)||entry.sample===Math.floor(now/minute)) continue;
    entry.sample=Math.floor(now/minute);
    const stats=traffic(mac,now);
    for (const kind of ['upload','bandwidth']) {
      const {bytes,average}=stats[kind];
      if (!cfg[kind]||stats.hours<3||bytes<cfg[kind]*1e6||bytes<average*3||entry[kind]===stats.start) continue;
      entry[kind]=stats.start;
      const destinations=stats.destinations(kind);
      notify(mac,kind==='upload'?'ALARM_LARGE_UPLOAD':'ALARM_ABNORMAL_BANDWIDTH_USAGE',
        (kind==='upload'?'Unusual upload':'Unusual bandwidth')+' · '+Math.round(bytes/1e6)+' MB vs '+Math.round(average/1e6)+' MB hourly average'+
          (destinations.length?' · '+destinations.join(', '):''),{'p.totalUsage':bytes,'p.dest.name':destinations[0]});
    }
  }
  state.presence=next;
  if (!valid) for (const e of Object.values(next)) e.at=0;
}

// Only import EVE alerts from the administrator-managed local sensor.
// Read complete lines with a bounded cursor, including across rotation.
function suricata(state,snapshot,now,file='/var/log/openwalla-suricata/eve.json') {
  let fd;
  const events=[];
  try {
    fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    const {ino,size}=fs.fstatSync(fd);
    const prior=state.eve;
    let start=prior?.ino===ino&&prior.offset<=size?prior.offset:0;
    const skip=start<size-524288;
    if (skip) start=size-524288;
    const b=Buffer.alloc(size-start);
    const n=fs.readSync(fd,b,0,b.length,start);
    const end=b.subarray(0,n).lastIndexOf(10)+1;
    state.eve={ino,offset:start+end};
    const devices=new Map((snapshot?.devices||[]).map(d=>[d.ipv4,d]));
    for (const line of b.toString('utf8',0,end).split('\n').slice(skip?1:0)) {
      if (!line||line.length>65536) continue;
      let r;
      try { r=JSON.parse(line); } catch { continue; }
      const a=r?.alert,ts=Date.parse(r?.timestamp);
      if (r?.event_type!=='alert'||!Number.isSafeInteger(a?.signature_id)||!Number.isFinite(ts)||ts>now+60000||
          ts<now-86400000||!require('node:net').isIP(r.src_ip)||!require('node:net').isIP(r.dest_ip)) continue;
      const device=devices.get(r.src_ip)||devices.get(r.dest_ip);
      events.push(new AlarmCore('ALARM_SURICATA_NOTICE',ts/1000,device?.mac||r.src_ip,{
        title:'Suricata #'+a.signature_id+' · '+String(a.signature||'Signature match').slice(0,150)+' · '+r.src_ip+' → '+r.dest_ip,
        'p.device.mac':device?.mac,'p.device.ip':device?.ipv4,'p.dest.ip':r.dest_ip,
        'p.suricata.category':String(a.category||'').slice(0,80),'p.suricata.severity':Number(a.severity),
        'p.suricata.signatureId':a.signature_id}));
    }
  } catch(e) { if (e.code!=='ENOENT') state.eveError=true; }
  finally { if (fd!==undefined) fs.closeSync(fd); }
  return events.slice(-100);
}
module.exports={settings,muted,observe,suricata};
