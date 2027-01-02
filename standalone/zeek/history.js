'use strict';

const {DatabaseSync} = require('node:sqlite');
const {isIPv4,BlockList}=require('node:net');
const nonInternet=new BlockList();
for (const range of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16',
  '172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24',
  '203.0.113.0/24','224.0.0.0/3']) {
  const [address,prefix]=range.split('/');
  nonInternet.addSubnet(address,Number(prefix));
}
const linkRates = require('../../sensor/linkRates');
const {project} = require('./flows');
const {classify,catalog}=require('../apps');

const {Intervals,addTraffic,mergeTraffic} = require('../../net2/flowStats');
const {subtractPrevious} = require('../../net2/zeekRecords');
const ticks = new Intervals();
const hour = 3600;
const day = 86400;
const pageSize = 100;
const capacity = 500000;

const chartRanges = new Map([[1,60],[24,hour],[168,hour],[720,6*hour]]);
// Include the open minute/hour and align the first bucket with stored data.
function chartStart(now,hours) {
  const unit=hours===1?60:hour;
  return ticks.getLargerIntervalTick(now/1000,unit)-hours*hour;
}
const interfaceTarget = i=>'intf:'+(i.uuid||i.name);
const earliest = now => ticks.getIntervalTick(now/1000,day)-6*day;

// Store attributed endpoints, never raw HTTP requests or unrelated multicast traffic.
function openHistory(file, limit = capacity) {
  const db = new DatabaseSync(file);
  // Existing databases switch to incremental reclamation on manual compaction.
  if (!db.prepare('PRAGMA page_count').get().page_count) db.exec('PRAGMA auto_vacuum=INCREMENTAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS retention(id INTEGER PRIMARY KEY, days INTEGER, rows INTEGER);
    CREATE TABLE IF NOT EXISTS device_evidence(
      target TEXT, source TEXT, at INTEGER, hint TEXT, PRIMARY KEY(target,source,at)
    );
    CREATE INDEX IF NOT EXISTS evidence_expiry ON device_evidence(at);
    CREATE TABLE IF NOT EXISTS quota_days(
      start INTEGER, target TEXT, upload INTEGER, download INTEGER, PRIMARY KEY(start,target)
    );
    CREATE TABLE IF NOT EXISTS traffic_minutes(
      target TEXT, start INTEGER, upload INTEGER, download INTEGER, PRIMARY KEY(target,start)
    );
    CREATE INDEX IF NOT EXISTS minute_expiry ON traffic_minutes(start);
    CREATE TABLE IF NOT EXISTS bandwidth(
      name TEXT NOT NULL, at INTEGER NOT NULL, rx REAL, tx REAL, PRIMARY KEY(name,at)
    );
    CREATE INDEX IF NOT EXISTS bandwidth_expiry ON bandwidth(at);
    CREATE TABLE IF NOT EXISTS history(
      target TEXT NOT NULL, identity TEXT NOT NULL, activity REAL NOT NULL,
      body TEXT NOT NULL, PRIMARY KEY(target,identity)
    );
    CREATE INDEX IF NOT EXISTS recent ON history(target,activity DESC,identity DESC);
    CREATE INDEX IF NOT EXISTS expiry ON history(activity);
  `);
  // Atomic, one-time backfill from the existing archive. No raw logs required.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='traffic_hours'").get()) {
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE traffic_hours(target TEXT, start INTEGER, upload INTEGER, download INTEGER,
        connections INTEGER, PRIMARY KEY(target,start));
      CREATE INDEX traffic_expiry ON traffic_hours(start);
      INSERT INTO traffic_hours SELECT target,CAST(activity/3600 AS INTEGER)*3600,
        SUM(json_extract(body,'$.upload')),SUM(json_extract(body,'$.download')),COUNT(*)
        FROM history GROUP BY 1,2;
      COMMIT;`);
  }
  // Maintain AppTimeUsageSensor's per-device minute buckets locally. One
  // 60-bit mask per application and hour avoids retaining visited domains.
  const migrateApps=!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='app_usage'").get();
  if (migrateApps) db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE app_usage(
      unit INTEGER, start INTEGER, target TEXT, app TEXT, upload INTEGER, download INTEGER,
      connections INTEGER, seen INTEGER, active INTEGER, PRIMARY KEY(unit,start,target,app)
    ) WITHOUT ROWID;`);
  const addApp=db.prepare(`INSERT INTO app_usage VALUES(?,?,?,?,?,?,?,?,1 << ?)
    ON CONFLICT(unit,start,target,app) DO UPDATE SET
      upload=upload+excluded.upload,download=download+excluded.download,
      connections=connections+excluded.connections,seen=MAX(seen,excluded.seen),active=active | excluded.active`);
  function recordApp(target,activity,flow,bytes,connections,now) {
    const id=classify(flow),seen=Math.floor(activity);
    const minute=ticks.getIntervalTick(activity,60);
    const put=unit=>addApp.run(unit,ticks.getIntervalTick(activity,unit),target,id,bytes.upload,bytes.download,
      connections,seen,(minute/60)%60);
    put(hour);
    if (minute>=chartStart(now,1)) put(60);
  }
  if (migrateApps) {
    try {
      // Older aggregate totals have no host evidence. Replay only retained
      // device rows, once, with their last known activity and cumulative bytes.
      const now=Date.now();
      const rows=db.prepare("SELECT target,activity,body FROM history WHERE target!='self' AND activity>=?");
      for (const row of rows.iterate(chartStart(now,720))) {
        const flow=JSON.parse(row.body);
        recordApp(row.target,row.activity,flow,flow,1,now);
      }
      db.exec('COMMIT');
    } catch(err) { db.exec('ROLLBACK'); db.close(); throw err; }
  }
  db.function('observed_minutes',{useBigIntArguments:true,deterministic:true},bits=>{
    let count=0;
    while (bits) {bits &= bits-1n;count++;}
    return count;
  });
  const removeApps=db.prepare('DELETE FROM app_usage WHERE unit=? AND start<?');
  const appRows=db.prepare(`SELECT app,target,SUM(upload) AS upload,SUM(download) AS download,
      SUM(connections) AS connections,MAX(seen) AS seen,SUM(observed_minutes(active)) AS minutes
    FROM app_usage WHERE unit=? AND start BETWEEN ? AND ? AND (? IS NULL OR target=?)
    GROUP BY app,target ORDER BY SUM(upload+download) DESC,target`);
  function applications(range,target,now) {
    if (!chartRanges.has(range)) throw RangeError('Unsupported application range');
    const start=chartStart(now,range),end=Math.floor(now/1000),items=new Map();
    for (const row of appRows.iterate(range===1?60:hour,start,end,target,target)) {
      const id=row.app;
      if (!items.has(id)) {
        const entry=catalog.apps.find(a=>a.id===id);
        items.set(id,{id,name:entry?.name||'Unclassified',category:catalog.categories[entry?.category]||'Other',
          upload:0,download:0,connections:0,minutes:0,seen:0,devices:0,top:[]});
      }
      const item=items.get(id);
      mergeTraffic(item,row);
      item.minutes+=row.minutes;
      item.connections+=row.connections;
      item.seen=Math.max(item.seen,row.seen);
      item.devices++;
      if (item.top.length<10) item.top.push(row);
    }
    const apps=[...items.values()].sort((a,b)=>b.upload+b.download-a.upload-a.download||a.id.localeCompare(b.id));
    return {start,end,apps};
  }
  const valid = p=>p && [1,3,7,14,30].includes(p.days) && [50000,100000,250000,500000].includes(p.rows);
  const savedPrefs=db.prepare('SELECT days,rows FROM retention WHERE id=1').get();
  let prefs=valid(savedPrefs)?savedPrefs:{days:1,rows:capacity};
  const prior = db.prepare('SELECT activity,body FROM history WHERE target=? AND identity=?');
  const increment = db.prepare(`INSERT INTO traffic_hours VALUES(?,?,?,?,?)
    ON CONFLICT(target,start) DO UPDATE SET upload=upload+excluded.upload,
      download=download+excluded.download, connections=connections+excluded.connections`);
  const minute=db.prepare('INSERT INTO traffic_minutes VALUES(?,?,?,?) ON CONFLICT(target,start) DO UPDATE SET upload=upload+excluded.upload,download=download+excluded.download');
  const trimMinutes=db.prepare('DELETE FROM traffic_minutes WHERE start<?');
  function recordBytes(target,at,upload,download,connections) {
    increment.run(target,ticks.getIntervalTick(at,hour),upload,download,connections);
    if (target!=='self') minute.run(target,ticks.getIntervalTick(at,60),upload,download);
  }
  // Reuse BroDetect's intf:UUID namespace. Exclude interface and firewall
  // counters from the device ranking so the same transfer isn't counted twice.
  function queries(table) {
    return {
      points:db.prepare('SELECT start,upload,download FROM '+table+' WHERE target=? AND start BETWEEN ? AND ? ORDER BY start'),
      top:db.prepare('SELECT target,SUM(upload) AS upload,SUM(download) AS download FROM '+table+
        " WHERE start BETWEEN ? AND ? AND target!='self' AND target NOT GLOB 'intf:*' GROUP BY target HAVING SUM(upload+download)>0 ORDER BY SUM(upload+download) DESC,target LIMIT 10")
    };
  }
  const short=queries('traffic_minutes'),long=queries('traffic_hours');
  function chart(target,range,now) {
    const step=chartRanges.get(range);
    if (!step) throw RangeError('Unsupported traffic range');
    const start=chartStart(now,range),end=Math.floor(now/1000);
    const query=range===1?short:long;
    const points=new Map(),total={download:0,upload:0};
    for (const row of query.points.all(target,start,end)) {
      const at=start+ticks.getIntervalTick(row.start-start,step);
      const point=points.get(at)||{at,upload:0,download:0};
      mergeTraffic(point,row);
      mergeTraffic(total,row);
      points.set(at,point);
    }
    return {start,end,step,total,points:[...points.values()],top:query.top.all(start,end)};
  }
  const evidence=db.prepare('INSERT OR IGNORE INTO device_evidence VALUES(?,?,?,?)');
  const forget=db.prepare('DELETE FROM device_evidence WHERE at<?');
  const capEvidence=db.prepare('DELETE FROM device_evidence WHERE rowid IN (SELECT rowid FROM device_evidence ORDER BY at DESC LIMIT -1 OFFSET 8192)');
  const recent=db.prepare('SELECT source,at,hint FROM device_evidence WHERE target=? AND source=? AND at>=? ORDER BY at DESC LIMIT 24');
  function fingerprints(mac,now) {
    return ['http','dhcp'].flatMap(source=>recent.all(mac,source,now-7*day*1000))
      .sort((a,b)=>b.at-a.at).map(row=>({...row,hint:JSON.parse(row.hint)}));
  }
  const charge=db.prepare(`INSERT INTO quota_days VALUES(?,?,?,?)
    ON CONFLICT(start,target) DO UPDATE SET upload=upload+excluded.upload,download=download+excluded.download`);
  const trimUsage=db.prepare('DELETE FROM quota_days WHERE start<?');
  const totals=db.prepare(`SELECT target,SUM(upload) AS upload,SUM(download) AS download
    FROM quota_days WHERE start>=? AND start<? GROUP BY target`);
  function usage(start,end) {
    return new Map(totals.all(start,end).map(row=>[row.target,row]));
  }
  const byDevice=db.prepare(`SELECT target,SUM(upload) AS upload,SUM(download) AS download
    FROM traffic_hours WHERE start BETWEEN ? AND ? AND target!='self' AND target NOT GLOB 'intf:*' GROUP BY target`);
  function deviceTotals(now) {
    return new Map(byDevice.all(chartStart(now,24),Math.floor(now/1000)).map(row=>[row.target,row]));
  }
  const trimTotals = db.prepare('DELETE FROM traffic_hours WHERE start<?');
  const hours = db.prepare('SELECT start,upload,download,connections FROM traffic_hours WHERE target=? AND start>=? ORDER BY start DESC');
  function summary(target,now) {
    const hourly = [], days = new Map();
    for (const row of hours.all(target,earliest(now))) {
      if (row.start >= ticks.getIntervalTick(now/1000,hour)-23*hour) hourly.push(row);
      const start = ticks.getIntervalTick(row.start,day);
      const total = days.get(start) || {start,upload:0,download:0,connections:0};
      mergeTraffic(total,row);
      total.connections += row.connections;
      days.set(start,total);
    }
    return {hourly,daily:[...days.values()]};
  }
  const putRate = db.prepare('INSERT OR IGNORE INTO bandwidth VALUES(?,?,?,?)');
  const trimRates = db.prepare('DELETE FROM bandwidth WHERE at < ?');
  const getRates = db.prepare('SELECT at,rx,tx FROM bandwidth WHERE name=? AND at>=? ORDER BY at');
  const counters = new Map();
  function recordLinks({observedAt:at,links,interfaces=[]},now) {
    if (!Number.isFinite(at) || Math.abs(now-at)>45000 || !Array.isArray(links)) return;
    for (const {name,index,rxBytes:rx,txBytes:tx} of links) {
      if (![rx,tx].every(n=>Number.isSafeInteger(n) && n>=0)) continue;
      const prev = counters.get(name);
      if (prev && at<=prev.at) continue;
      const intf=interfaces.find(i=>i.name===name);
      if (!intf) continue;
      const target=interfaceTarget(intf);
      if (prev && prev.index===index && prev.target===target && prev.type===intf.type &&
          at-prev.at<=45000 && rx>=prev.rx && tx>=prev.tx) {
        const rate=linkRates({rx,tx},prev,(at-prev.at)/1000);
        // LAN receive is client upload. WAN receive is client download.
        const up=intf.type==='lan'?rx-prev.rx:tx-prev.tx;
        const down=intf.type==='lan'?tx-prev.tx:rx-prev.rx;
        db.exec('BEGIN IMMEDIATE');
        try {
          if (putRate.run(name,at,rate.rx,rate.tx).changes) recordBytes(target,at/1000,up,down,0);
          db.exec('COMMIT');
        } catch(err) { db.exec('ROLLBACK'); throw err; }
      }
      counters.set(name,{at,index,rx,tx,target,type:intf.type});
    }
  }
  function bandwidth(name,now) {
    return getRates.all(name,now-day*1000);
  }
  const save = db.prepare(`INSERT INTO history VALUES(?,?,?,?)
    ON CONFLICT(target,identity) DO UPDATE SET activity=excluded.activity,body=excluded.body
    WHERE excluded.activity >= activity AND excluded.body != body`);
  const expired = db.prepare('DELETE FROM history WHERE activity < ?');
  const evict = db.prepare('DELETE FROM history WHERE rowid IN (SELECT rowid FROM history ORDER BY activity LIMIT ?)');
  const count = db.prepare('SELECT count(*) AS n FROM history');
  const select = db.prepare(`SELECT body,activity FROM history WHERE target=? AND activity>=?
    ORDER BY activity DESC,identity DESC LIMIT ? OFFSET ?`);
  let previous = new Map();
  function prune(now,policy=prefs) {
    forget.run(now-7*day*1000);
    capEvidence.run();
    trimUsage.run(now-33*day*1000);
    removeApps.run(60,chartStart(now,1));
    removeApps.run(hour,chartStart(now,720));
    trimMinutes.run(chartStart(now,1));
    trimTotals.run(chartStart(now,720));
    trimRates.run(now-day*1000);
    expired.run(now/1000-policy.days*day);
    const excess = count.get().n-Math.min(limit,policy.rows);
    if (excess > 0) evict.run(excess);
  }
  function storage() {
    const {page_size:size}=db.prepare('PRAGMA page_size').get();
    const bytes=db.prepare('PRAGMA page_count').get().page_count*size;
    const reusable=db.prepare('PRAGMA freelist_count').get().freelist_count*size;
    let disk=null;
    if (file!==':memory:') {
      const {bavail,bsize,blocks}=require('node:fs').statfsSync(file);
      const available=bavail*bsize, total=blocks*bsize;
      disk={available,total,low:available<Math.max(1024**3,total*0.05)};
    }
    return {...prefs,bytes,reusable,disk,count:count.get().n,
      canCompact:!!reusable && !!disk && disk.available>bytes*2+256*1024**2};
  }
  function configure(input,now) {
    if (!valid(input)) throw RangeError('Invalid flow retention');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('INSERT OR REPLACE INTO retention VALUES(1,?,?)').run(input.days,input.rows);
      prune(now,input);
      db.exec('COMMIT');
      prefs={days:input.days,rows:input.rows};
    } catch(err) { db.exec('ROLLBACK'); throw err; }
  }
  function compact() {
    if (!storage().canCompact) throw RangeError('Compaction unavailable');
    db.exec('PRAGMA auto_vacuum=INCREMENTAL; VACUUM');
  }
  function maintain(now) {
    prune(now);
    db.exec('PRAGMA incremental_vacuum(256); PRAGMA optimize');
  }
  function ingest(batch,intf,devices,now) {
    const clients = new Map();
    if (intf.type === 'lan') {
      for (const d of devices) if (d.intf === intf.uuid) {
        clients.set(d.ipv4,d);
        for (const ip of d.ipv6Addr || []) clients.set(ip,d);
      }
    }
    const next = new Map();
    db.exec('BEGIN');
    try {
      for (const sample of batch.fingerprints||[]) {
        const {mac,ip,ts,source,hint}=sample;
        if (!isIPv4(ip) || !mac || clients.get(ip)?.mac!==mac ||
            !Number.isFinite(ts) || Math.abs(ts-now/1000)>3600 ||
            !['dhcp','http'].includes(source) || !hint || !Object.keys(hint).length ||
            !Object.entries(hint).every(([key,value])=>['type','os','model','brand','client'].includes(key) &&
              typeof value==='string' && /^[a-zA-Z0-9 ._-]{1,48}$/.test(value))) continue;
        evidence.run(mac,source,Math.floor(ts*1000),JSON.stringify(hint));
      }
      for (const c of batch.rows) {
        const activity = c.ts+c.du;
        if (!Number.isFinite(activity) || activity < now/1000-day || activity > now/1000+60) continue;
        const id = JSON.stringify([intf.name,c.uid,c.ts,c.sh,c.dh,c.sp[0],c.dp,c.pr]);
        function record(device) {
          const flow = project(c,intf,device);
          if (!flow) return;
          const target = device ? device.mac.toUpperCase() : 'self';
          const body = JSON.stringify({...flow,interface:intf.name});
          const key = target+id;
          if (previous.get(key) !== body) {
            // Zeek republishes cumulative counters. Only charge the increase,
            // including across restarts and when the final record arrives.
            const saved = prior.get(target,id);
            const old = saved ? JSON.parse(saved.body) : previous.has(key) ? JSON.parse(previous.get(key)) : null;
            const inbound = flow.direction === 'Inbound';
            const delta = {orig_bytes:c.ob,resp_bytes:c.rb};
            if (old) {
              if (saved?.activity > activity || (!old.ongoing && flow.ongoing)) return;
              subtractPrevious(delta,{orig_bytes:inbound ? old.download : old.upload,
                resp_bytes:inbound ? old.upload : old.download});
              if (delta.orig_bytes<0 || delta.resp_bytes<0) return;
            }
            if (save.run(target,id,activity,body).changes && (!old || delta.orig_bytes || delta.resp_bytes)) {
              const bytes = {upload:0,download:0};
              addTraffic(bytes,inbound ? 'out' : 'in',delta.orig_bytes,delta.resp_bytes);
              // Attribute only newly observed public IPv4 bytes to the router's local day.
              const remote=inbound?c.sh:c.dh;
              if (device && isIPv4(remote) && !nonInternet.check(remote) && !clients.has(remote) &&
                  !intf.addresses?.has(remote) && remote!==intf.ip_address)
                charge.run(new Date(activity*1000).setHours(0,0,0,0),target,bytes.upload,bytes.download);
              if (device) recordApp(target,activity,flow,bytes,old?0:1,now);
              recordBytes(target,activity,bytes.upload,bytes.download,old ? 0 : 1);
            }
          }
          next.set(key,body);
        }
        record();
        for (const ip of [c.sh,c.dh]) if (clients.has(ip)) record(clients.get(ip));
      }
      prune(now);
      db.exec('COMMIT');
      previous = next;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  function page(target,index,now) {
    const rows = select.all(target,now/1000-prefs.days*day,pageSize+1,index*pageSize);
    return {days:prefs.days,summary:summary(target,now),more:rows.length>pageSize,flows:rows.slice(0,pageSize).map(row=>{
      const flow = JSON.parse(row.body);
      if (row.activity < now/1000-210) flow.ongoing = false;
      return flow;
    })};
  }
  const listTargets=db.prepare("SELECT DISTINCT target FROM traffic_hours WHERE target!='self' AND target NOT GLOB 'intf:*' AND start>=? ORDER BY target");
  const older=db.prepare("SELECT DISTINCT target FROM history WHERE target!='self' AND activity>=?");
  function targets(now,charts=false) {
    if (charts) return listTargets.all(chartStart(now,720)).map(row=>row.target);
    const targets=listTargets.all(earliest(now)).map(row=>row.target);
    if (prefs.days<7) return targets;
    return [...new Set([...targets,...older.all(now/1000-prefs.days*day).map(row=>row.target)])].sort();
  }
  // Use the activity index and a bounded sample even on a busy firewall.
  const recentInbound=db.prepare(`SELECT * FROM (
    SELECT target,activity,body FROM history WHERE activity>=? ORDER BY activity DESC LIMIT 10000
  ) WHERE json_extract(body,'$.direction')='Inbound' ORDER BY activity DESC`);
  function inbound(now,interfaces,links) {
    return require('../exposure').observed(recentInbound.all(now/1000-day),interfaces,links);
  }
  // Each hourly bitmap already deduplicates simultaneous connections. OR
  // it across devices and applications before counting active minutes.
  db.exec('CREATE INDEX IF NOT EXISTS app_budget ON app_usage(target,app,start) WHERE unit=3600');
  const masks=db.prepare('SELECT start,active FROM app_usage WHERE unit=3600 AND start BETWEEN ? AND ? AND target=? AND app=?');
  masks.setReadBigInts(true);
  function appMinutes(macs,apps,start,now) {
    const hours=new Map();
    for (const mac of macs) for (const app of apps)
      for (const row of masks.iterate(Math.floor(start/3600000)*3600,Math.floor(now/1000),mac,app))
        hours.set(row.start,(hours.get(row.start)||0n)|row.active);
    let count=0;
    for (const [hour,bits] of hours) for (let m=0;m<60;m++) {
      const at=Number(hour)*1000+m*60000;
      if (at>=start&&at<=now&&(bits&(1n<<BigInt(m)))) count++;
    }
    return count;
  }
  const hourly=db.prepare('SELECT start,upload,download FROM traffic_hours WHERE target=? AND start BETWEEN ? AND ?');
  const topRemote=db.prepare(`SELECT json_extract(body,'$.ip') ip,
    sum(json_extract(body,'$.upload')+?*json_extract(body,'$.download')) volume
    FROM history WHERE target=? AND activity>=? GROUP BY ip ORDER BY volume DESC LIMIT 3`);
  function anomaly(mac,now) {
    const start=Math.floor(now/3600000)*3600, rows=hourly.all(mac,start-7*86400,start);
    const prior=rows.filter(r=>r.start<start),current=rows.find(r=>r.start===start);
    const stats={start,hours:prior.length,destinations:k=>topRemote.all(Number(k==='bandwidth'),mac,start).map(r=>r.ip)};
    for (const kind of ['upload','bandwidth']) {
      const total=r=>r.upload+(kind==='upload'?0:r.download);
      stats[kind]={bytes:current?total(current):0,average:prior.reduce((n,r)=>n+total(r),0)/(prior.length||1)};
    }
    return stats;
  }
  return {anomaly,appMinutes,inbound,storage,configure,compact,maintain,ingest,prune,fingerprints,usage,deviceTotals,page,targets,chart,applications,recordLinks,bandwidth,close:()=>db.close()};
}

module.exports = {openHistory,interfaceTarget,chartRanges,capacity,maxPages:Math.ceil(capacity/pageSize)};
