'use strict';

const tags=require('../net2/TagCore');
const clock=require('../alarm/ScheduleCore');
const quarantine=require('./quarantine');
const empty={revision:0,items:[]};
const keys=(o,list)=>o && Object.getPrototypeOf(o)===Object.prototype &&
  Object.keys(o).length===list.length && list.every(k=>Object.hasOwn(o,k));

function change(state,edit,known,now=Date.now()) {
  if (!keys(edit,['revision','uid','value']) || edit.revision!==state.revision)
    throw Error('Refresh groups before editing');
  const {uid,value}=edit;
  const old=state.items.find(g=>g.uid===uid);
  if (!old && (uid!==null || value===null)) throw Error('Unknown group');
  const items=state.items.filter(g=>g!==old);
  const revision=state.revision+1;
  if (value!==null) {
    if (!keys(value,['name','members','blocked','schedule']) || typeof value.name!=='string' ||
        !value.name.trim() || value.name.length>48 || /[\x00-\x1f\x7f]/.test(value.name) ||
        typeof value.blocked!=='boolean' || items.length>=64) throw Error('Invalid group');
    const name=value.name.trim();
    if (tags.byName(items,name,'group')) throw Error('Duplicate name');
    quarantine.validate(value.members,256);
    if (known && value.members.some(m=>!known.has(m)&&!old?.members.includes(m))) throw Error('Unknown LAN device');
    if (value.schedule!==null) clock.validate(value.schedule);
    items.push(tags.record({...value,type:'group'},uid??String(revision),name,old?.createTs??Math.floor(now/1000)));
    items.sort((a,b)=>Number(a.uid)-Number(b.uid));
  }
  return {revision,items};
}

function evaluate(groups,schedules,now,validMac) {
  const scheduled=clock.evaluate(schedules,now,validMac);
  const members=new Set(Object.keys(schedules));
  const reasons={};
  for (const g of groups.items) {
    quarantine.validate(g.members,256);
    const reason=g.blocked?'Internet paused':g.schedule && clock.reason(g.schedule,now);
    if (reason) reasons[g.uid]=reason;
    for (const mac of g.members) {
      members.add(mac);
      if (reason) scheduled[mac]??=g.name+' · '+reason;
    }
  }
  // Reserve room for 512 manual pauses even when every window is active.
  if (members.size>512) throw Error('Too many scheduled or grouped devices');
  return {scheduled,reasons};
}
module.exports={empty,change,evaluate};
