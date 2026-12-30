'use strict';

const {DatabaseSync} = require('node:sqlite');
const {isIPv4,BlockList} = require('node:net');
const {hitCount,deviceAction} = require('../sensor/adblockCore');
const isMac = require('../net2/isMacAddress');
const {isLocalDomainSuffixValid} = require('../util/domainRules');

// Match the most specific server rule, including upstream exceptions.
function index(text) {
  const rules = new Map();
  let blocked = 0;
  for (const line of text.split('\n')) {
    const match = /^server=\/([^/]+)\/(#?)$/.exec(line);
    if (!match) continue;
    rules.set(match[1],!match[2]);
    if (!match[2]) blocked++;
  }
  return {mode:text.split('\n',1)[0].slice(2),blocked,matches(domain) {
    while (domain.includes('.')) {
      if (rules.has(domain)) return rules.get(domain);
      domain = domain.slice(domain.indexOf('.')+1);
    }
    return false;
  }};
}

function open(file) {
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS hits(id TEXT PRIMARY KEY,ts REAL,mac TEXT,domain TEXT);
    CREATE INDEX IF NOT EXISTS byTime ON hits(ts);
    CREATE TABLE IF NOT EXISTS settings(reset REAL);`);
  let reset = db.prepare('SELECT reset FROM settings').get()?.reset || 0;
  const insert = db.prepare('INSERT OR IGNORE INTO hits VALUES(?,?,?,?)');
  const trim = db.prepare('DELETE FROM hits WHERE ts<?');
  const cap = db.prepare('DELETE FROM hits WHERE rowid IN (SELECT rowid FROM hits ORDER BY ts LIMIT ?)');
  const count = db.prepare('SELECT COUNT(*) AS n FROM hits');
  const week = 7*86400;
  function prune(now) { trim.run(now-week); }
  function collect(batch,plan,policy,rules,since,now,native=false) {
    if (native) {
      if (!plan || batch?.gateway!==plan.gateway || !Array.isArray(batch.rows)) return false;
      batch={interface:plan.lan,checkedAt:batch.checkedAt,negatives:batch.rows};
    }
    if (!plan || batch?.interface!==plan.lan || !Array.isArray(batch.negatives) ||
        !Number.isFinite(batch.checkedAt) || Math.abs(batch.checkedAt/1000-now)>45) return false;
    if ((!native && !rules.blocked) || !batch.negatives.length) return true;
    const lan = new BlockList();
    const [ip,prefix] = plan.network.split('/');
    lan.addSubnet(ip,Number(prefix));
    db.exec('BEGIN');
    try {
      for (const e of batch.negatives.slice(native?-8192:-4096)) {
        if (!e || typeof e.id!=='string' || e.id.length>128 || !Number.isFinite(e.ts) ||
            e.ts<Math.max(since,now-90) || e.ts>now+2 || typeof e.mac!=='string' ||
            !isIPv4(e.src) || !lan.check(e.src) || e.src===plan.gateway || !isLocalDomainSuffixValid(e.domain)) continue;
        if (native) {
          if ((isMac(e.mac) || e.mac===e.src) && hitCount({ac:'block',reason:'adblock',ts:e.ts,ct:1},reset))
            insert.run('native:'+e.id,e.ts,e.mac,e.domain);
          continue;
        }
        if (!isMac(e.mac) || e.id.startsWith('native:') || !isIPv4(e.dst) ||
            (e.dst!==plan.gateway && (!policy.protect || lan.check(e.dst))) ||
            !rules.matches(e.domain)) continue;
        const mode = deviceAction(policy.devices[e.mac]);
        if (mode==='off' || (mode==='inherit' && !policy.default)) continue;
        if (hitCount({ac:'block',reason:'adblock',ts:e.ts,ct:1},reset))
          insert.run(e.id,e.ts,e.mac,e.domain);
      }
      const excess=count.get().n-100000;
      if (excess>0) cap.run(excess);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
    return true;
  }
  function summary(now,native=false) {
    const source=native ? "id LIKE 'native:%'" : "id NOT LIKE 'native:%'";
    const query=sql=>db.prepare(sql.replace('WHERE ts','WHERE '+source+' AND ts'));
    const cutoff=now-86400;
    const total=query('SELECT COUNT(*) n FROM hits WHERE ts>=?');
    return {day:total.get(cutoff).n,week:total.get(now-week).n,
      top:query('SELECT domain,count(*) n FROM hits WHERE ts>=? GROUP BY domain ORDER BY n DESC,domain LIMIT 10').all(cutoff),
      devices:query('SELECT mac,count(*) n FROM hits WHERE ts>=? GROUP BY mac ORDER BY n DESC LIMIT 512').all(cutoff),
      recent:query('SELECT ts,mac,domain FROM hits WHERE ts>=? ORDER BY ts DESC LIMIT 25').all(now-week)};
  }
  function clear(now) {
    db.exec('BEGIN;DELETE FROM hits;DELETE FROM settings;');
    db.prepare('INSERT INTO settings VALUES(?)').run(now);
    db.exec('COMMIT');
    reset=now;
  }
  return {prune,collect,summary,clear,close:()=>db.close()};
}
module.exports = {index,open};
