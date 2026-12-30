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

const {Intervals,addTraffic,mergeTraffic} = require('../../net2/flowStats');
const {subtractPrevious} = require('../../net2/zeekRecords');
const ticks = new Intervals();
const hour = 3600;
const day = 86400;
const pageSize = 100;
const capacity = 500000;

const earliest = now => ticks.getIntervalTick(now/1000,day)-6*day;

// Store attributed endpoints, never raw HTTP requests or unrelated multicast traffic.
function openHistory(file, limit = capacity) {
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE IF NOT EXISTS device_evidence(
      target TEXT, source TEXT, at INTEGER, hint TEXT, PRIMARY KEY(target,source,at)
    );
    CREATE INDEX IF NOT EXISTS evidence_expiry ON device_evidence(at);
    CREATE TABLE IF NOT EXISTS quota_days(
      start INTEGER, target TEXT, upload INTEGER, download INTEGER, PRIMARY KEY(start,target)
    );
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
  const prior = db.prepare('SELECT activity,body FROM history WHERE target=? AND identity=?');
  const increment = db.prepare(`INSERT INTO traffic_hours VALUES(?,?,?,?,?)
    ON CONFLICT(target,start) DO UPDATE SET upload=upload+excluded.upload,
      download=download+excluded.download, connections=connections+excluded.connections`);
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
  function recordLinks({observedAt:at,links},now) {
    if (!Number.isFinite(at) || Math.abs(now-at)>45000 || !Array.isArray(links)) return;
    for (const {name,index,rxBytes:rx,txBytes:tx} of links) {
      if (![rx,tx].every(n=>Number.isSafeInteger(n) && n>=0)) continue;
      const prev = counters.get(name);
      if (prev && at<=prev.at) continue;
      counters.set(name,{at,index,rx,tx});
      if (!prev || prev.index!==index || at-prev.at>45000 || rx<prev.rx || tx<prev.tx) continue;
      const rate = linkRates({rx,tx},prev,(at-prev.at)/1000);
      putRate.run(name,at,rate.rx,rate.tx);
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
  function prune(now) {
    forget.run(now-7*day*1000);
    capEvidence.run();
    trimUsage.run(now-33*day*1000);
    trimTotals.run(earliest(now));
    trimRates.run(now-day*1000);
    expired.run(now/1000-day);
    const excess = count.get().n-limit;
    if (excess > 0) evict.run(excess);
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
              increment.run(target,ticks.getIntervalTick(activity,hour),bytes.upload,bytes.download,old ? 0 : 1);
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
    const rows = select.all(target,now/1000-day,pageSize+1,index*pageSize);
    return {summary:summary(target,now),more:rows.length>pageSize,flows:rows.slice(0,pageSize).map(row=>{
      const flow = JSON.parse(row.body);
      if (row.activity < now/1000-210) flow.ongoing = false;
      return flow;
    })};
  }
  const listTargets = db.prepare("SELECT DISTINCT target FROM traffic_hours WHERE target!='self' AND start>=? ORDER BY target");
  function targets(now) {
    return listTargets.all(earliest(now)).map(row=>row.target);
  }
  return {ingest,prune,fingerprints,usage,page,targets,recordLinks,bandwidth,close:()=>db.close()};
}

module.exports = {openHistory,capacity,maxPages:Math.ceil(capacity/pageSize)};
