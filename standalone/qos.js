'use strict';

const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const core=require('../net2/QoSCore');
const {validate}=require('./quarantine');
const priorities={high:core.PRIO_HIGH,normal:core.PRIO_REG,low:core.PRIO_LOW};
const empty={revision:0,enabled:false,upload:null,download:null,rules:[]};
const exact=(v,keys)=>v && Object.getPrototypeOf(v)===Object.prototype &&
  Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
const rate=n=>Number.isFinite(n)&&n>=0.1&&n<=10000&&Number.isInteger(n*10);
const tag=s=>/^tag:[1-9]\d*$/.test(s);

function check(state) {
  if (!exact(state,['revision','enabled','upload','download','rules']) ||
      !Number.isSafeInteger(state.revision)||state.revision<0||typeof state.enabled!=='boolean' ||
      !Array.isArray(state.rules)||state.rules.length>64) throw Error('Invalid queue');
  for (const n of [state.upload,state.download])
    if (!(n===null && !state.enabled) && !rate(n)) throw Error('Invalid line rate');
  const used=new Set();
  for (const v of state.rules) {
    if (!exact(v,['scope','upload','download','priority']) || typeof v.scope!=='string' ||
        used.has(v.scope)||typeof v.priority!=='string'||!Object.hasOwn(priorities,v.priority) ||
        ![v.upload,v.download].every(n=>n===null||rate(n))) throw Error('Invalid bandwidth policy');
    if (!tag(v.scope)) validate([v.scope]);
    used.add(v.scope);
  }
  return state;
}
function change(old,next,groups,known) {
  check(next);
  if (next.revision!==old.revision) throw Error('Refresh Smart Queue');
  for (const {scope} of next.rules) {
    if (old.rules.some(v=>v.scope===scope)) continue;
    if (tag(scope)?!groups.items.some(g=>'tag:'+g.uid===scope):known&&!known.has(scope))
      throw Error('Unknown scope');
  }
  return {...next,revision:old.revision+1};
}

// An individual override belongs to its own class. The first matching
// group owns any remaining member, even if that member has other tags.
function classes(state,groups) {
  check(state);
  return [{id:1,priority:'normal',members:[]},...assignMembers(state.rules,groups)
    .map((item,i)=>({...item,id:i+2}))];
}
function assignMembers(rules,groups) {
  const assigned=new Set();
  const result=[];
  for (const item of [...rules].sort((a,b)=>Number(tag(a.scope))-Number(tag(b.scope)))) {
    const macs=tag(item.scope)?groups.items.find(g=>'tag:'+g.uid===item.scope)?.members||[]:[item.scope];
    validate(macs);
    const members=macs.filter(m=>!assigned.has(m));
    if (!members.length) continue;
    members.forEach(m=>assigned.add(m));
    result.push({...item,members});
  }
  return result;
}

const table='ip firewalla_qos';
const hex=n=>'0x'+(n>>>0).toString(16);
const mark=id=>hex(id<<23);
const mask=hex(core.QOS_UPLOAD_MASK);
const root={upload:'fa10:',download:'fa20:'};
const validDevice=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,14}$/.test(s);
function plan(state,groups,{wan,lan}) {
  if (!validDevice(wan)||!validDevice(lan)||wan===lan||!state.enabled) throw Error('Expected active router');
  const queues=classes(state,groups);
  const nft=['create table '+table,'add chain '+table+' upload { type filter hook forward priority -149; policy accept; }'];
  const match='add rule '+table+' upload iifname "'+lan+'" oifname "'+wan+'" ';
  const assign=id=>'meta mark set (meta mark & '+hex(~core.QOS_UPLOAD_MASK)+') | '+mark(id)+' return';
  const tc=[];
  for (const direction of ['upload','download']) {
    const up=direction==='upload',dev=up?wan:lan,parent=root[direction];
    const total=state[direction],line=Math.round(total*1000)+'kbit';
    // Aggregate ceiling and per-class FQ-CoDel. Unclassified local traffic
    // (including management SSH) takes HTB's direct path.
    tc.push(['qdisc','add','dev',dev,'root','handle',parent,'htb']);
    tc.push(core.classArgs(dev,parent,parent+'1',core.DEFAULT_PRIO,line,line,core.limits(total).burstLimit,60000));
    for (const q of queues) {
      const speed=Math.min(total,q[direction]??total);
      const {burstLimit,quantum}=core.limits(speed);
      const base=Math.min(200,Math.floor(total*1000/queues.length),Math.round(speed*1000));
      const id=parent+(q.id+15).toString(16);
      tc.push(core.classArgs(dev,parent+'1',id,priorities[q.priority],base+'kbit',
        Math.round(speed*1000)+'kbit',burstLimit,Math.round(quantum)));
      tc.push(['qdisc','replace','dev',dev,'parent',id,'fq_codel']);
      const filter=['filter','add','dev',dev,'parent',parent,'protocol','ip','pref'];
      if (up) {
        tc.push([...filter,'10','handle',mark(q.id)+'/'+mask,'fw','indev',lan,'classid',id]);
        if (q.members.length) nft.push(match+'ether saddr { '+q.members.join(', ')+' } '+assign(q.id));
      } else {
        const flower=['flower','skip_hw','indev',wan];
        if (q.id===1) tc.push([...filter,'20',...flower,'classid',id]);
        for (const mac of q.members) tc.push([...filter,'10',...flower,'dst_mac',mac,'classid',id]);
      }
    }
  }
  nft.push(match+assign(1));
  return {wan,lan,tc:tc.map(args=>args.join(' ')).join('\n')+'\n',nft:nft.join('\n')+'\n'};
}
const run=(tool,args,input)=>execFileSync('/usr/sbin/'+tool,args,{input,encoding:'utf8',timeout:8000,stdio:'pipe'});
const dir='/run/firewalla-network/';
function manager(runtime=dir,exec=run) {
  const file=runtime+'qos-owner.json';
  const read=name=>JSON.parse(fs.readFileSync(name,'utf8'));
  const tableExists=()=>exec('nft',['list','tables']).split('\n').includes('table '+table);
  function inspect(device,handle,owned) {
    if (!validDevice(device)) throw Error('Invalid device');
    const queues=JSON.parse(exec('tc',['-j','qdisc','show','dev',device]));
    const current=queues.find(q=>q.root);
    if (owned && current?.kind==='htb' && current.handle===handle) return true;
    if (queues.some(q=>q.handle!=='0:'||!['noqueue','mq','pfifo_fast','fq_codel','fq'].includes(q.kind)))
      throw Error('Existing traffic control on '+device);
    return false;
  }
  function remove() {
    if (!fs.existsSync(file)) return;
    const {wan,lan}=read(file);
    if (tableExists()) exec('nft',['delete','table','ip','firewalla_qos']);
    for (const [dev,handle] of [[wan,root.upload],[lan,root.download]]) {
      if (inspect(dev,handle,true)) exec('tc',['qdisc','del','dev',dev,'root','handle',handle]);
    }
    fs.unlinkSync(file);
  }
  function start(body) {
    const {lan,wan,tc,nft}=body;
    inspect(wan,root.upload,false);
    inspect(lan,root.download,false);
    if (tableExists()) throw Error('Reserved Smart Queue table in use');
    exec('nft',['--check','-f','-'],nft);
    fs.writeFileSync(file,JSON.stringify({wan,lan}),{flag:'wx',mode:0o600});
    try {
      exec('tc',['-batch','-'],tc);
      exec('nft',['-f','-'],nft);
    } catch (err) { remove(); throw err; }
  }
  function apply(state,groups,action) {
    if (!state.enabled && !fs.existsSync(file)) return;
    const profile=state.enabled?read(runtime+(action==='init'?'pending':'active')+'.json'):null;
    const body=profile && plan(state,groups,profile);
    remove();
    if (body) start(body);
  }
  return {apply,remove,start};
}
function selftest() {
  if (fs.readlinkSync('/proc/self/ns/net')===fs.readlinkSync('/proc/1/ns/net'))
    throw Error('Expected isolated network namespace');
  const runtime=fs.mkdtempSync('/run/firewalla-queue.')+'/';
  const m=manager(runtime);
  try {
    const state={...empty,enabled:true,upload:10,download:50,
      rules:[{scope:'02:00:00:00:00:02',upload:1,download:2.5,priority:'high'}]};
    m.start(plan(state,{items:[]},{wan:'testwan',lan:'testlan'}));
    for (const [device,id] of [['testwan',root.upload],['testlan',root.download]]) {
      const classes=run('tc',['class','show','dev',device]);
      const filters=run('tc',['filter','show','dev',device,'parent',id]);
      if (!classes.includes('class htb '+id+'11 ') || !filters.includes('protocol ip'))
        throw Error('Missing queue class or filter on '+device);
    }
  } finally { m.remove(); fs.rmdirSync(runtime); }
}
module.exports={empty,check,change,classes,assignMembers,plan,manager,selftest};
if (require.main===module && process.argv[2]==='selftest') selftest();
