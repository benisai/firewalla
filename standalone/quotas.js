'use strict';

const {dataPlan}=require('../sensor/dataPlanCore');
const {mergeTraffic}=require('../net2/flowStats');
const {validate}=require('./quarantine');
const empty={revision:0,rules:[],over:{}};
const exact=(o,keys)=>o && Object.getPrototypeOf(o)===Object.prototype &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));

function cycle(period,now) {
  const d=new Date(now);
  d.setHours(0,0,0,0);
  if (period==='weekly') d.setDate(d.getDate()-(d.getDay()+6)%7);
  if (period==='monthly') d.setDate(1);
  const start=d.getTime();
  if (period==='monthly') d.setMonth(d.getMonth()+1);
  else d.setDate(d.getDate()+(period==='weekly'?7:1));
  return {start,end:d.getTime()};
}
function check(state) {
  if (!exact(state,['revision','rules','over']) || !Number.isSafeInteger(state.revision) || state.revision<0 ||
      !Array.isArray(state.rules) || state.rules.length>64 || !state.over ||
      Object.getPrototypeOf(state.over)!==Object.prototype) throw Error('Invalid quotas');
  const seen=new Set();
  for (const rule of state.rules) {
    if (!exact(rule,['scope','period','limitMB']) || typeof rule.scope!=='string' || seen.has(rule.scope) ||
        !['daily','weekly','monthly'].includes(rule.period) || !Number.isInteger(rule.limitMB) ||
        rule.limitMB<1 || rule.limitMB>1000000000) throw Error('Invalid data limit');
    if (!/^tag:[1-9]\d{0,15}$/.test(rule.scope)) validate([rule.scope]);
    seen.add(rule.scope);
  }
  for (const [scope,end] of Object.entries(state.over))
    if (!seen.has(scope) || !Number.isSafeInteger(end) || end<=0) throw Error('Invalid quota expiry');
  return state;
}
function change(old,input,groups,known) {
  check(input);
  if (input.revision!==old.revision) throw Error('Refresh quotas');
  for (const {scope} of input.rules) {
    if (old.rules.some(r=>r.scope===scope)) continue;
    if (scope.startsWith('tag:')?!groups.items.some(g=>'tag:'+g.uid===scope):known&&!known.has(scope))
      throw Error('Unknown quota target');
  }
  return {...input,revision:old.revision+1};
}
function members(scope,groups) {
  return scope.startsWith('tag:')?groups.items.find(g=>'tag:'+g.uid===scope)?.members || []:[scope];
}
function report(state,groups,now,usage) {
  const cycles=new Map(),over={};
  const rows=state.rules.map(({scope,period,limitMB})=>{
    const {start,end}=cycle(period,now);
    if (!cycles.has(start)) cycles.set(start,usage(start,end));
    const totals={download:0,upload:0};
    const targets=members(scope,groups);
    for (const mac of targets) {
      const traffic=cycles.get(start).get(mac);
      if (traffic) mergeTraffic(totals,traffic);
    }
    const limit=limitMB*1000000;
    const plan=dataPlan(totals.download,totals.upload,limit);
    if (plan.level==='over') over[scope]=end;
    return {scope,period,start,end,...totals,limit,...plan,members:targets.length};
  });
  return {rows,over};
}
function enforce(state,groups,now,scheduled,reasons) {
  const all=new Set(Object.keys(scheduled));
  for (const {scope,period} of state.rules) {
    const targets=members(scope,groups);
    for (const mac of targets) all.add(mac);
    if (state.over[scope]!==cycle(period,now).end) continue;
    const group=scope.startsWith('tag:') && groups.items.find(g=>'tag:'+g.uid===scope);
    const label=(group?group.name+' · ':'')+period+' quota reached';
    if (group) reasons[group.uid]??=label;
    for (const mac of targets) scheduled[mac]??=label;
  }
  if (all.size>512) throw Error('Too many scheduled or metered devices');
}
module.exports={empty,check,change,cycle,report,enforce};
