'use strict';
const apps=require('./apps');
const {cycle}=require('./quotas');
const {validate}=require('./quarantine');
const empty={revision:0,rules:[],grants:[]};
const exact=(o,fields)=>o&&Object.keys(o).sort().join(' ')===fields;
const members=(scope,groups)=>scope.startsWith('tag:')?
  groups.items.find(g=>'tag:'+g.uid===scope)?.members||[]:[scope];
const validApp=id=>apps.catalog.apps.some(a=>a.id===id);
const includes=(r,app)=>apps.selected(r).some(a=>a.id===app);
function check(state,groups,known) {
  if (!exact(state,'grants revision rules')||!Number.isSafeInteger(state.revision)||state.revision<0||
      !Array.isArray(state.rules)||state.rules.length>32||!Array.isArray(state.grants)||state.grants.length>32)
    throw Error('Invalid time budgets');
  const seen=new Set();
  for (const r of state.rules) {
    if (!exact(r,'minutes scope target type until')||!apps.managed(r)||!apps.selected(r).length||
        !Number.isInteger(r.minutes)||r.minutes<1||r.minutes>1440||!Number.isSafeInteger(r.until)||r.until<0)
      throw Error('Invalid time limit');
    if (/^tag:[1-9]\d*$/.test(r.scope)) {
      if (!groups.items.some(g=>'tag:'+g.uid===r.scope)) throw Error('Unknown budget group');
    } else {
      validate([r.scope]);
      if (known&&!known.has(r.scope)) throw Error('Unknown device');
    }
    const key=r.scope+'/'+r.type+'/'+r.target;
    if (seen.has(key)) throw Error('Duplicate time limit');
    seen.add(key);
  }
  for (const g of state.grants) {
    validate([g.mac]);
    if (!exact(g,'app mac until')||!validApp(g.app)||!Number.isSafeInteger(g.until)||g.until<=0)
      throw Error('Invalid time grant');
  }
  return state;
}
function report(state,groups,usage,now) {
  const {start,end}=cycle('daily',now);
  const rules=state.rules.map(r=>{
    const used=usage(members(r.scope,groups),apps.selected(r).map(a=>a.id),start,now);
    return {...r,used,until:used>=r.minutes?end:0};
  });
  const grants=state.grants.filter(g=>g.until>now);
  return {rules,grants,end,revision:state.revision};
}
function saved({rules,grants,revision}) {
  return {revision,rules:rules.map(({used,...r})=>r),grants};
}
function eligible(state,groups,mac,app,now) {
  return state.rules.some(r=>r.until>now&&members(r.scope,groups).includes(mac)&&includes(r,app));
}
// Only omit this budget's block. A grant must never insert an allow ahead of
// an unrelated policy. Split categories only for a member with a live grant.
function compile(state,groups,now) {
  const items=new Map();
  for (const r of state.rules) if (r.until>now) {
    for (const scope of members(r.scope,groups)) {
      const exceptions=state.grants.filter(g=>g.until>now&&g.mac===scope&&includes(r,g.app));
      const targets=exceptions.length?apps.selected(r).filter(a=>!exceptions.some(g=>g.app===a.id))
        .map(a=>({type:'app',target:a.id})):[r];
      for (const {type,target} of targets) {
        const uid='time-'+scope+'-'+type+'-'+target;
        items.set(uid,{uid,scope,type,target,action:'block',protocol:'any',port:'',disabled:false});
      }
    }
  }
  return [...items.values()];
}
module.exports={empty,check,report,saved,compile,eligible,validApp};
