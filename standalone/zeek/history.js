'use strict';

const {DatabaseSync} = require('node:sqlite');
const linkRates = require('../../sensor/linkRates');
const {project} = require('./flows');

const day = 86400;
const pageSize = 100;
const capacity = 500000;

// Store attributed endpoints, never raw HTTP requests or unrelated multicast traffic.
function openHistory(file, limit = capacity) {
  const db = new DatabaseSync(file);
  db.exec(`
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
    trimRates.run(now-day*1000);
    expired.run(now/1000-day);
    const excess = count.get().n-limit;
    if (excess > 0) evict.run(excess);
  }
  function ingest(batch,intf,devices,now) {
    const clients = new Map();
    if (intf.type === 'lan') {
      for (const d of devices) if (d.intf === intf.uuid) clients.set(d.ipv4,d);
    }
    const next = new Map();
    db.exec('BEGIN');
    try {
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
          if (previous.get(key) !== body) save.run(target,id,activity,body);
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
    return {more:rows.length>pageSize,flows:rows.slice(0,pageSize).map(row=>{
      const flow = JSON.parse(row.body);
      if (row.activity < now/1000-210) flow.ongoing = false;
      return flow;
    })};
  }
  // Seek to the next device in the index instead of scanning half a million flows per refresh.
  const nextTarget = db.prepare('SELECT target,activity FROM history WHERE target>? ORDER BY target,activity DESC LIMIT 1');
  function targets(now) {
    const result = [];
    let key = '';
    for (let row; (row = nextTarget.get(key));) {
      key = row.target;
      if (key !== 'self' && row.activity >= now/1000-day) result.push(key);
    }
    return result;
  }
  return {ingest,prune,page,targets,recordLinks,bandwidth,close:()=>db.close()};
}

module.exports = {openHistory,capacity,maxPages:Math.ceil(capacity/pageSize)};
