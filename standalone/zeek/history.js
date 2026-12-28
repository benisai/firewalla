'use strict';

const {DatabaseSync} = require('node:sqlite');
const {project} = require('./flows');

const day = 86400;
const pageSize = 100;
const capacity = 500000;

// Store attributed endpoints, never raw HTTP requests or unrelated multicast traffic.
function openHistory(file, limit = capacity) {
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE IF NOT EXISTS history(
      target TEXT NOT NULL, identity TEXT NOT NULL, activity REAL NOT NULL,
      body TEXT NOT NULL, PRIMARY KEY(target,identity)
    );
    CREATE INDEX IF NOT EXISTS recent ON history(target,activity DESC,identity DESC);
    CREATE INDEX IF NOT EXISTS expiry ON history(activity);
  `);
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
  return {ingest,prune,page,targets,close:()=>db.close()};
}

module.exports = {openHistory,capacity,maxPages:Math.ceil(capacity/pageSize)};
