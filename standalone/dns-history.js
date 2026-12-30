'use strict';

const {DatabaseSync}=require('node:sqlite');
const {BlockList,isIPv4}=require('node:net');
const isMac=require('../net2/isMacAddress');
const {isLocalDomainSuffixValid}=require('../util/domainRules');

function open(file) {
  const db=new DatabaseSync(file);
  db.exec(`PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS dns(id TEXT PRIMARY KEY,ts INTEGER,mac TEXT,ip TEXT,domain TEXT,action TEXT);
    CREATE INDEX IF NOT EXISTS dnsTime ON dns(ts);
    CREATE TABLE IF NOT EXISTS prefs(id INTEGER PRIMARY KEY,days INTEGER,cleared REAL);
    INSERT OR IGNORE INTO prefs VALUES(1,7,0)`);
  const prefs=()=>db.prepare('SELECT days,cleared FROM prefs WHERE id=1').get();
  const add=db.prepare('INSERT OR IGNORE INTO dns VALUES(?,?,?,?,?,?)');
  const expire=db.prepare('DELETE FROM dns WHERE ts<?');
  const cap=db.prepare('DELETE FROM dns WHERE rowid IN (SELECT rowid FROM dns ORDER BY ts,rowid LIMIT ?)');
  const count=db.prepare('SELECT COUNT(*) AS n FROM dns');
  function prune(now) { expire.run(now-prefs().days*86400); }
  function collect(batch,plan,now) {
    if (!Array.isArray(batch?.events) || batch.gateway!==plan.gateway ||
        !Number.isFinite(batch.checkedAt) || Math.abs(batch.checkedAt/1000-now)>45) return false;
    const lan=new BlockList();
    const [ip,bits]=plan.network.split('/');
    lan.addSubnet(ip,Number(bits));
    const {days,cleared}=prefs();
    if (!days) return true;
    db.exec('BEGIN');
    try {
      for (const r of batch.events.slice(-16384)) {
        if (!r || typeof r.id!=='string' || !/^[a-f0-9-]{1,64}$/.test(r.id) ||
            !Number.isSafeInteger(r.ts) || r.ts<=cleared || r.ts<now-90 || r.ts>now+2 ||
            !isIPv4(r.sh) || !lan.check(r.sh) || r.sh===plan.gateway ||
            typeof r.mac!=='string' || (!isMac(r.mac) && r.mac!==r.sh) ||
            !isLocalDomainSuffixValid(r.dn) || r.dn==='firewalla-acl-probe.invalid' ||
            !(r.ac==='allow' || (r.ac==='block' && ['adblock','family','bypass'].includes(r.reason)))) continue;
        add.run(r.id,r.ts,r.mac,r.sh,r.dn,r.ac==='block' && r.reason!=='adblock'?r.reason:r.ac);
      }
      const excess=count.get().n-100000;
      if (excess>0) cap.run(excess);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
    return true;
  }
  function handle(m,now) {
    if (m.action==='dnsClear' || m.action==='dnsRetention') {
      const days=m.action==='dnsClear'?prefs().days:m.days;
      if (![0,1,3,7,14,30].includes(days)) throw Error('Invalid retention');
      const clear=m.action==='dnsClear' || !days || !prefs().days;
      db.exec('BEGIN');
      try {
        db.prepare('UPDATE prefs SET days=?,cleared=? WHERE id=1').run(days,clear?now:prefs().cleared);
        if (clear) db.exec('DELETE FROM dns');
        else prune(now);
        db.exec('COMMIT');
      } catch (err) { db.exec('ROLLBACK'); throw err; }
      return {ok:true};
    }
    const {search='',device='',filter='',page=0}=m;
    if (m.action!=='dnsLogs' || typeof search!=='string' || search.length>254 ||
        typeof device!=='string' || device.length>17 || !['','block','allow'].includes(filter) ||
        !Number.isInteger(page) || page<0 || page>=4000) throw Error('Invalid query');
    const args=[],where=[];
    if (device) { where.push('mac=?'); args.push(device); }
    if (filter==='block') where.push("action IN ('block','family','bypass')");
    else if (filter) { where.push('action=?'); args.push(filter); }
    if (search.trim()) {
      where.push('(instr(domain,?) OR instr(ip,?) OR instr(mac,?))');
      args.push(search.trim().toLowerCase(),search.trim(),search.trim().toUpperCase());
    }
    const sql=where.length?' WHERE '+where.join(' AND '):'';
    const rows=db.prepare('SELECT ts,mac,ip,domain,action FROM dns'+sql+' ORDER BY ts DESC,rowid DESC LIMIT 26 OFFSET ?').all(...args,page*25);
    for (const r of rows) if (['family','bypass'].includes(r.action)) { r.reason=r.action; r.action='block'; }
    return {days:prefs().days,more:rows.length>25,rows:rows.slice(0,25),
      devices:db.prepare('SELECT DISTINCT mac FROM dns ORDER BY mac LIMIT 512').all().map(d=>d.mac)};
  }
  return {collect,handle,prune,close:()=>db.close()};
}
module.exports={open};
