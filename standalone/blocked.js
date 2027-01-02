'use strict';
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const {isIP}=require('node:net');
const {parsePacket,identity}=require('./rule-stats');
const {ethernet}=require('../sensor/aclRecord');
const file='/var/lib/firewalla-blocked/history.sqlite';
const age=30*86400000;
const run=(cmd,...args)=>execFileSync(cmd,args,{encoding:'utf8',timeout:5000,maxBuffer:16*1024*1024});

// Only a non-terminating LOG immediately before an existing terminal DROP.
// Never flush, replace or move a verdict. Policy sampling uses the existing renderer.
function logArgs(chain) {
  return ['-m','limit','--limit','12/minute','--limit-burst','3','-j','LOG',
    '--log-prefix','OWB:'+chain+':','--log-level','debug'];
}
function guard(chain,ipt) {
  const list=()=>ipt('-S',chain).split('\n').filter(l=>l.startsWith('-A '+chain+' '));
  const tag='OWB:'+chain+':',end='-A '+chain+' -j DROP';
  const ready=rows=>rows.at(-1)===end && rows.at(-2)?.includes(tag) && rows.at(-2).includes(' -j LOG ');
  const before=list();
  if (before.at(-1)!==end) throw Error('Missing terminal drop');
  if (!before.some(l=>l.includes(tag))) {
    ipt('-I',chain,String(before.length),...logArgs(chain));
    if (!ready(list())) {
      ipt('-D',chain,...logArgs(chain));
      throw Error('Firewall changed during setup');
    }
  } else if (!ready(before)) throw Error('Unexpected sampling position');
  ipt('-C',chain,...logArgs(chain));
}
function cleanup(ipt) {
  // FireRouter removes its own forwarding rules individually before -X.
  // Remove only this sampler. All other chains are flushed by their owners.
  const chain='FIREWALLA_FWD';
  if (ipt('-S',chain).includes('OWB:'+chain+':')) ipt('-D',chain,...logArgs(chain));
}
function verifySampler(chain,rows,ipt) {
  if (rows.at(-2)?.includes(' -j LOG ') && rows.at(-2).includes('OWB:'+chain+':') &&
      rows.at(-1)==='-A '+chain+' -j DROP') {
    ipt('-C',chain,...logArgs(chain));
    rows.splice(-2,1);
  }
}
const iface=v=>/^[a-zA-Z0-9_.:-]{1,15}$/.test(v||'')?v:'';
function parse(output,state,wans,now) {
  const rules=new Map((state.custom?.items||[]).filter(r=>r.action==='block').map(r=>[identity(r),r]));
  const rows=[];
  for (const line of output.split('\n')) {
    if (!line) continue;
    let event;
    try { event=JSON.parse(line); } catch { continue; }
    const {MESSAGE:msg,__CURSOR:cursor,__REALTIME_TIMESTAMP:time}=event||{};
    const at=Math.floor(Number(time)/1000);
    if (typeof msg!=='string'||typeof cursor!=='string'||!cursor||cursor.length>512||
        !Number.isSafeInteger(at)||at>now||at<now-age) continue;
    const id=msg.match(/^OWR:([a-f0-9]{16}) /)?.[1],rule=rules.get(id);
    const chain=msg.match(/^OWB:(FIREWALLA6?_(?:IN|FWD)|FW6_ROUTE|policy):/)?.[1];
    if (!rule&&!chain) continue; // A sampled RETURN is never evidence of a block.
    const packet=parsePacket(msg.slice(chain?chain.length+5:21),at/1000);
    if (!packet) continue;
    const {flow,fields}=packet;
    const input=iface(fields.IN),outputIf=iface(fields.OUT);
    if (!input||isIP(flow.sh)!==isIP(flow.dh)||flow.dp>65535||flow.sp?.[0]>65535) continue;
    const inbound=wans.includes(input);
    const direction=inbound?'inbound':!outputIf?'router':wans.includes(outputIf)?'outbound':'forwarded';
    const {srcMac}=ethernet(fields.MAC||'');
    const mac=!inbound && /^(?:[A-F0-9]{2}:){5}[A-F0-9]{2}$/.test(srcMac)?srcMac:'';
    const reason=rule?'#'+rule.uid+' · '+rule.type+' '+(rule.target||rule.port):
      chain==='policy'?'Device or network policy':chain.endsWith('_IN')?'Router default drop':'Forwarding default drop';
    rows.push({cursor,at,sh:flow.sh,dh:flow.dh,pr:flow.pr,sp:flow.sp?.[0]??null,dp:flow.dp??null,
      input,outputIf,direction,mac,reason,uid:rule?.uid||'',scope:rule?.scope||''});
  }
  return rows;
}
function save(db,rows,now,issues) {
  db.exec(`CREATE TABLE IF NOT EXISTS samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,cursor TEXT UNIQUE,at INTEGER,sh TEXT,dh TEXT,pr TEXT,
    sp INTEGER,dp INTEGER,input TEXT,outputIf TEXT,direction TEXT,mac TEXT,reason TEXT,uid TEXT,scope TEXT);
    CREATE INDEX IF NOT EXISTS recent ON samples(at DESC,id DESC);
    CREATE TABLE IF NOT EXISTS health (id INTEGER PRIMARY KEY,checked INTEGER,gap INTEGER,issues TEXT);
    BEGIN IMMEDIATE`);
  try {
    const last=db.prepare('SELECT * FROM health').get();
    const gap=issues.length||last && now-last.checked>180000?now:last?.gap||0;
    const add=db.prepare('INSERT OR IGNORE INTO samples VALUES(NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    for (const r of rows) add.run(r.cursor,r.at,r.sh,r.dh,r.pr,r.sp,r.dp,r.input,r.outputIf,r.direction,r.mac,r.reason,r.uid,r.scope);
    db.prepare('DELETE FROM samples WHERE at<?').run(now-age);
    db.exec('DELETE FROM samples WHERE id IN (SELECT id FROM samples ORDER BY at DESC,id DESC LIMIT -1 OFFSET 10000)');
    db.prepare('INSERT OR REPLACE INTO health VALUES(1,?,?,?)').run(now,gap,issues.join(', '));
    db.exec('COMMIT');
  } catch(err) { db.exec('ROLLBACK'); throw err; }
}

function query(filters,now=Date.now(),path=file) {
  const {q='',device='',direction='all',hours='24',before=''}=filters;
  if (Object.keys(filters).some(k=>!['q','device','direction','hours','before'].includes(k))||
      (device&&!/^(?:[A-F0-9]{2}:){5}[A-F0-9]{2}$/.test(device))||
      !['all','inbound','outbound','router','forwarded'].includes(direction)||
      !['1','24','168','720'].includes(hours)||typeof q!=='string'||q.length>128||
      (before&&!/^\d{1,15}:\d{1,15}$/.test(before))) throw new RangeError('Invalid history filter');
  const [at,id]=before?before.split(':').map(Number):[now,Number.MAX_SAFE_INTEGER];
  const db=new DatabaseSync(path,{readOnly:true,timeout:500});
  try {
    const health=db.prepare('SELECT checked,gap,issues FROM health').get();
    const rows=db.prepare(`SELECT id,at,sh,dh,pr,sp,dp,input,outputIf,direction,mac,reason,uid,scope
      FROM samples WHERE at>=? AND (at,id)<(?,?) AND (?='all' OR direction=?)
      AND (?='' OR mac=?) AND (?='' OR instr(lower(printf('%s %s %s %s %s %s %s %s %s %s',sh,dh,pr,sp,dp,input,outputIf,mac,reason,scope)),lower(?))>0)
      ORDER BY at DESC,id DESC LIMIT 51`).all(now-Number(hours)*3600000,at,id,direction,direction,device,device,q.trim(),q.trim());
    const next=rows.length>50?rows[49].at+':'+rows[49].id:null;
    return {...health,stale:!health||now-health.checked>180000,rows:rows.slice(0,50),next};
  } finally { db.close(); }
}

function collect() {
  const read=path=>JSON.parse(fs.readFileSync(path));
  const base='/run/firewalla-network/';
  const wans=[read('/etc/firewalla/network.json').routing.global.default.viaIntf];
  if (fs.existsSync(base+'standby.json')) wans.push(read(base+'standby.json').name);
  const state=read(base+'policies.json'),issues=[];
  for (const suffix of ['', '6']) {
    const ipt=(...args)=>run('/usr/sbin/ip'+suffix+'tables','-w','2',...args);
    const chains=['FIREWALLA'+suffix+'_IN','FIREWALLA'+suffix+'_FWD'];
    if (suffix && fs.existsSync(base+'ipv6.json')) chains.push('FW6_ROUTE');
    for (const chain of chains) {
      try { guard(chain,ipt); } catch { issues.push(chain); }
    }
    if (!suffix) {
      const policy=ipt('-S','FIREWALLA_POLICY');
      if (state.geoIncoming && !ipt('-t','mangle','-S','FW_GEO_IN').includes(' -j LOG ')) issues.push('inbound GeoIP logging');
      if (policy.includes(' -j DROP')&&!policy.includes(' -j LOG ')) issues.push('policy logging');
    }
  }
  let rows=[];
  try {
    const journal=run('/usr/bin/journalctl','-k','--quiet','--no-pager','-o','json','--output-fields=MESSAGE','--since=-3min','-n','4096');
    if (journal.trimEnd().split('\n').length>=4096) issues.push('journal limit');
    rows=parse(journal,state,wans,Date.now());
  } catch { issues.push('kernel journal'); }
  const db=new DatabaseSync(file,{timeout:1000});
  try { save(db,rows,Date.now(),issues); } finally { db.close(); }
}
module.exports={parse,query,save,guard,logArgs,verifySampler,cleanup};
if (require.main===module) {
  if (process.argv[2]==='selftest') {
    if (fs.readlinkSync('/proc/1/ns/net')===fs.readlinkSync('/proc/self/ns/net')) throw Error('Isolated network namespace required');
    const ipt=(...args)=>run('/usr/sbin/iptables','-w','2',...args);
    ipt('-N','FIREWALLA_FWD');
    ipt('-A','FIREWALLA_FWD','-j','DROP');
    guard('FIREWALLA_FWD',ipt);
    guard('FIREWALLA_FWD',ipt);
    cleanup(ipt);
    ipt('-D','FIREWALLA_FWD','-j','DROP');
    ipt('-X','FIREWALLA_FWD');
  } else collect();
}
