'use strict';

const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {createHash,randomBytes}=require('node:crypto');
const {isIP}=require('node:net');
const RuleStat=require('../sensor/RuleStat');
const key='firewalla:standalone:rule-stats';
const runtime='/run/firewalla-network/';

// One identity across group members, DNS expansions, protocols and pauses.
// Editing the meaning of a rule starts a new series. No user text enters a tag.
function identity({uid,scope,action,type,target,protocol,port,direction}) {
  const fields=[uid,scope,action,type,target,protocol,port];
  if (direction&&direction!=='outbound') fields.push(direction);
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex').slice(0,16);
}

// Only counter-bearing verdicts carry a comment. The preceding LOG action
// continues to the same verdict and shares a per-rule sample budget.
function instrument(input,sample,epoch=randomBytes(6).toString('hex')) {
  // One shared budget for untagged policy drops (pauses, schedules, manual rules).
  if (sample) input=input.replace(/^(-A FIREWALLA_POLICY (?!.*--comment ow_).*?)-j DROP$/gm,
    (line,match)=>match+'-m hashlimit --hashlimit-name owpolicy --hashlimit-upto 12/minute --hashlimit-burst 3'+
      ' -j LOG --log-level debug --log-prefix OWB:policy:\n'+line);
  return input.replace(/^(-A (?:FIREWALLA_POLICY|FW_GEO_IN) .+?)-m comment --comment ow_([a-f0-9]{16}) (-j (?:DROP|RETURN))$/gm,
    (_,match,id,verdict)=>{
      const line=match+'-m comment --comment ow_'+id+'_'+epoch+' '+verdict;
      if (!sample) return line;
      return match+'-m hashlimit --hashlimit-name ow'+id.slice(0,12)+
        ' --hashlimit-upto 2/minute --hashlimit-burst 1 --hashlimit-htable-expire 60000'+
        ' -j LOG --log-level debug --log-prefix "OWR:'+id+' "\n'+line;
    });
}
function counters(output,epoch6) {
  const totals=new Map();
  for (const line of output.split('\n')) {
    const tag=line.match(/\/\* ow_([a-f0-9]{16})(?:_([a-f0-9]{12}))? \*\//);
    if (!tag) continue;
    const row=line.match(/^\s*(\d+)\s+(\d+)\s+(DROP|RETURN)\s/);
    if (!row) continue;
    const group=totals.get(tag[1])||{epoch:epoch6||tag[2],packets:0,bytes:0};
    group.packets+=Number(row[1]);
    group.bytes+=Number(row[2]);
    totals.set(tag[1],group);
  }
  return totals;
}

// Keep the same audit tuple as ACLAuditLogPlugin. Never retain a raw log
// message, payload, or inferred Zeek connection.
function parsePacket(msg,ts) {
  const fields=Object.fromEntries(require('../sensor/aclRecord').fields(msg));
  const {SRC:sh,DST:dh,PROTO:proto,SPT:sp,DPT:dp}=fields;
  if (!isIP(sh)||!isIP(dh)||!proto||!/^\w{1,16}$/.test(proto)) return null;
  const flow={ts,sh,dh,pr:proto.toLowerCase()};
  if (/^\d{1,5}$/.test(sp)&&/^\d{1,5}$/.test(dp)) Object.assign(flow,{sp:[+sp],dp:+dp});
  return {flow,fields};
}
function samples(output) {
  const byId=new Map();
  for (const line of output.split('\n')) {
    if (!line) continue;
    let event;
    try { event=JSON.parse(line); } catch { continue; }
    const msg=event?.MESSAGE, ts=Number(event?.__REALTIME_TIMESTAMP)/1e6;
    if (typeof msg!=='string'||!Number.isFinite(ts)) continue;
    const id=msg.match(/^OWR:([a-f0-9]{16}) /)?.[1];
    if (!id||byId.get(id)?.ts>=ts) continue;
    const packet=parsePacket(msg,ts);
    if (!packet) continue;
    const {flow}=packet;
    byId.set(id,flow);
  }
  return byId;
}

function merge(previous,state,sets,logs,now,reset) {
  const rows={};
  for (const rule of state.items) {
    const id=identity(rule);
    const prior=previous.rows?.[id]||{};
    const row={...prior,hitCount:prior.hitCount||0,bytes:prior.bytes||0};
    const stat=new RuleStat();
    stat.count=row.hitCount;
    stat.lastHitTs=row.lastHitTs||0;
    for (const [family,totals] of Object.entries(sets)) {
      const current=totals.get(id);
      if (!current) continue;
      const base=prior[family];
      const same=base?.epoch===current.epoch && current.packets>=base.packets && current.bytes>=base.bytes;
      const delta=current.packets-(same?base.packets:0);
      if (delta) stat.account({ct:delta},now);
      row.bytes+=current.bytes-(same?base.bytes:0);
      row[family]=current;
    }
    row.hitCount=stat.count;
    row.lastHitTs=stat.lastHitTs;
    const flow=logs.get(id);
    if (flow && row.hitCount && flow.ts>(row.resetTs||0) && flow.ts>(row.lastHitFlow?.ts||0))
      row.lastHitFlow=flow;
    if (reset==='all'||reset===rule.uid) {
      Object.assign(row,{hitCount:0,bytes:0,lastHitTs:0,resetTs:now});
      delete row.lastHitFlow;
    }
    rows[id]=row;
  }
  return {rows,checkedAt:now};
}
function report(state,raw) {
  const saved=JSON.parse(raw||'null');
  if (!saved?.rows) return null;
  const rows={};
  for (const rule of state.items) {
    const row=saved.rows[identity(rule)];
    if (!row) continue;
    const {hitCount,bytes,lastHitTs,lastHitFlow,resetTs}=row;
    rows[rule.uid]={hitCount,bytes,lastHitTs,lastHitFlow,resetTs};
  }
  return {checkedAt:saved.checkedAt,rows};
}
function run(cmd,args,input) {
  return execFileSync(cmd,args,{input,encoding:'utf8',timeout:3000,maxBuffer:64*1024*1024,stdio:['pipe','pipe','pipe']});
}
// All writers run under firewalla-policy.lock. One Redis SET commits totals,
// reset markers and baselines together, including after a lost CLI reply.
function collect(state,reset,execute=run,now=Date.now()/1000,dir=runtime) {
  if (reset!==undefined && reset!=='all' && !state.items.some(r=>r.uid===reset)) throw Error('Unknown rule');
  const redis=(args,input)=>execute('/usr/bin/redis-cli',['--raw',...args],input).trim();
  const previous=JSON.parse(redis(['GET',key])||'{}');
  const read=(tool,chain)=>execute('/usr/sbin/'+tool,['-w','2','-nvxL',chain]);
  const sets={v4:counters(read('iptables','FIREWALLA_POLICY'))};
  if (fs.existsSync(dir+'ipv6.json')) {
    const chains=['FW6_POLICY'];
    if (state.items.some(r=>!r.disabled&&r.scope==='firewall'&&['inbound','bidirection'].includes(r.direction)))
      chains.push('FW6_HOST','FW6_ROUTE');
    sets.v6=counters(chains.map(c=>read('ip6tables',c)).join('\n'),fs.statSync(dir+'ipv6.json').mtimeMs);
  }
  let logs=new Map();
  if (state.items.some(r=>!r.disabled && ['inbound','bidirection'].includes(r.direction))) {
    try { sets.inbound=counters(execute('/usr/sbin/iptables',['-w','2','-t','mangle','-nvxL','FW_GEO_IN'])); }
    catch { /* The first activation has no inbound chain yet. */ }
  }
  const changed=Object.entries(sets).some(([family,totals])=>[...totals].some(([id,total])=>{
    const old=previous.rows?.[id]?.[family];
    return total.packets && (old?.epoch!==total.epoch || old.packets!==total.packets);
  }));
  if (changed) {
    try {
      logs=samples(execute('/usr/bin/journalctl',['-k','--no-pager','-o','json','--since=-3min','-n','1024','--grep=^OWR:']));
    } catch { /* Packet totals do not depend on journal availability. */ }
  }
  const next=merge(previous,state,sets,logs,now,reset);
  if (redis(['-x','SET',key],JSON.stringify(next))!=='OK') throw Error('Statistics unavailable');
  return report(state,JSON.stringify(next));
}
module.exports={parsePacket,identity,instrument,counters,samples,merge,collect,report,key};
