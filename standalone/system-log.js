'use strict';

// Share the watchdog's unit inventory, never its recovery path.
const {allowed,critical}=require('./watchdog');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const units=[...allowed,...critical,'firewalla-watchdog.timer'];
const states=new Set(['active','inactive','failed','activating','deactivating','reloading','maintenance']);
const week=7*86400000;
function parseUnits(output) {
  const rows=new Map();
  for (const block of output.trim().split(/\n\s*\n/)) {
    const {Id,LoadState,ActiveState,NRestarts}=Object.fromEntries(block.split('\n').map(l=>l.split('=')));
    if (!units.includes(Id)) continue;
    const state=LoadState==='not-found'?'not installed':states.has(ActiveState)?ActiveState:'unknown';
    const restarts=/^\d{1,9}$/.test(NRestarts)?Number(NRestarts):null;
    rows.set(Id,{name:Id,state,restarts});
  }
  return units.map(name=>rows.get(name)||{name,state:'unknown',restarts:null});
}
async function systemUnits() {
  try {
    const {stdout}=await exec('/usr/bin/systemctl',['show','--no-pager','--property=Id,LoadState,ActiveState,NRestarts',...units],
      {timeout:4000,maxBuffer:65536,env:{LC_ALL:'C'}});
    return parseUnits(stdout);
  } catch (err) {
    // An absent optional unit can leave usable results for the remaining services.
    if (Number.isInteger(err.code) && err.stdout?.trim()) return parseUnits(err.stdout);
    throw err;
  }
}

function serviceLog(db) {
  db.exec('CREATE TABLE IF NOT EXISTS service_log(id INTEGER PRIMARY KEY, at INTEGER, unit TEXT, state TEXT, restarts INTEGER)');
  const insert=db.prepare('INSERT INTO service_log(at,unit,state,restarts) VALUES(?,?,?,?)');
  const prune=db.prepare('DELETE FROM service_log WHERE at<? OR id<=(SELECT max(id)-1000 FROM service_log)');
  const recent=db.prepare('SELECT at,unit AS name,state,restarts FROM service_log WHERE at>=? ORDER BY id DESC LIMIT 1000');
  const previous=new Map();
  let lastPrune=0;
  function record(rows,now) {
    const changes=rows.filter(row=>{
      const old=previous.get(row.name);
      return !old || old.state!==row.state || old.restarts!==row.restarts;
    });
    if (!changes.length && now-lastPrune<3600000) return;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const r of changes) insert.run(now,r.name,r.state,r.restarts);
      prune.run(now-week);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
    for (const r of changes) previous.set(r.name,r);
    lastPrune=now;
  }
  return {record,list:now=>recent.all(now-week)};
}

function monitor(log,read=systemUnits,clock=Date.now) {
  let current=null,pending;
  async function sample() {
    let rows;
    try { rows=await read(); }
    catch { rows=[]; }
    const at=clock();
    current={at,rows};
    try { log?.record(rows,at); }
    catch { current.writeError=true; }
    return current;
  }
  return ()=>{
    if (current && clock()>=current.at && clock()-current.at<30000) return Promise.resolve(current);
    if (!pending) pending=sample().finally(()=>{pending=null;});
    return pending;
  };
}

module.exports={monitor,serviceLog,parseUnits};
