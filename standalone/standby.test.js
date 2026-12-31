'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const core=require('../firerouter/core/standby');
const {firewall,overlay}=require('./standby');
const config={default:{type:'primary_standby',viaIntfs:['wan0'],backup:{viaIntfs:['wan1']}}};
const plan={wan:'wan0',lan:'inside',network:'10.10.0.0/24'};
const nic=(ifname,n)=>({ifname,address:'02:00:00:00:00:01',wired:true,flags:['LOWER_UP'],
  addr_info:[{local:'10.'+n+'.0.2',prefixlen:24,family:'inet',scope:'global'}]});
const routes=[{dst:'default',dev:'wan0',gateway:'10.1.0.1',metric:100},
  {dst:'default',dev:'wan1',gateway:'10.2.0.1',metric:500}];

test('only a distinct physical secondary on a non-overlapping lower-priority default qualifies',()=>{
  const find=(nic1,paths=routes)=>core.candidates(plan,[nic('wan0',1),nic1],paths,[plan.network,'10.30.0.0/24']);
  const spare=nic('wan1',2);
  assert.equal(find(spare)[0].name,'wan1');
  for (const change of [{master:'br0'},{wired:false},{flags:[]},{ifname:'inside'},{ifname:'fwv20'},
    {ifname:'x;id'},{addr_info:[]},nic('wan1',10),nic('wan1',30),nic('wan1',1)])
    assert.deepEqual(find({...spare,...change}),[]);
  for (const paths of [[],[routes[0]],routes.concat(routes[1]),[routes[0],{...routes[1],metric:100}]])
    assert.deepEqual(find(spare,paths),[]);
});

test('loss threshold, healthy standby requirement, failback delay and dead backup recovery',()=>{
  assert.equal(core.passed([false,false]),false);
  assert.equal(core.passed([false,true]),true);
  let state={};
  const tick=(a,b)=>{state=core.select(config,state,a,b);return state.active;};
  assert.equal(tick(false,true),'wan0');
  assert.equal(tick(false,true),'wan0');
  assert.equal(tick(true,true),'wan0');
  for (let i=0;i<4;i++) assert.equal(tick(false,false),'wan0');
  assert.equal(tick(false,true),'wan1');
  assert.equal(tick(true,true),'wan1');
  assert.equal(tick(true,true),'wan1');
  assert.equal(tick(false,true),'wan1');
  for (let i=0;i<2;i++) assert.equal(tick(true,true),'wan1');
  assert.equal(tick(true,true),'wan0');
  for (let i=0;i<3;i++) tick(false,true);
  assert.equal(tick(true,false),'wan0');
});

test('FireRouter backupFailback off retains a healthy backup',()=>{
  const held={default:{...config.default,backupFailback:false}};
  assert.equal(core.select(held,{active:'wan1',successes:2},true,true).active,'wan1');
});

test('standby forwarding preserves policy before acceptance, established returns and VLAN NAT',()=>{
  const lans=[plan,{lan:'fwv20',network:'10.20.0.0/24'}];
  const {filter,nat}=core.extra(lans,'wan1');
  assert.equal(filter.length,6);
  for (const [i,{lan,network}] of lans.entries()) {
    assert.deepEqual(filter[3*i],['FIREWALLA_FWD','-i',lan,'-o','wan1','-s',network,'-j','FIREWALLA_POLICY']);
    assert.match(filter[3*i+1].join(' '),/-i wan1 .*ESTABLISHED,RELATED -j ACCEPT/);
    assert.deepEqual(nat[i].slice(0,4),['-s',network,'-o','wan1']);
  }
  for (const open of [true,false]) {
    const ops=[];
    assert.throws(()=>firewall(lans,'wan1',open,{nat:(p,action)=>ops.push([p.nat,action]),filter:()=>{throw Error('reject');}}),/reject/);
    assert.deepEqual(ops.map(([r])=>r),[nat[0],nat[1],nat[1],nat[0]]);
    assert.deepEqual(ops.map(([,a])=>a),open?['-A','-A','-D','-D']:['-D','-D','-A','-A']);
  }
});

test('policy routing preserves specific routes and primary-bound replies without replacing networkd defaults',()=>{
  const spec={name:'wan1',gateway:'10.2.0.1',source:'10.1.0.2'};
  const rows=overlay(spec);
  assert.deepEqual(rows[0],['route','default','via',spec.gateway,'dev','wan1','table','30811','proto','196']);
  assert.deepEqual(rows[1].slice(-4),['lookup','main','suppress_prefixlength','0']);
  assert.deepEqual(rows[2].slice(-5),['not','from',spec.source,'lookup','30811']);
  for (const changes of [{name:'wan1 -bad'},{gateway:'bad'},{source:'0/0'}])
    assert.throws(()=>overlay({...spec,...changes}));
});

test('FireRouter classifies standby as WAN and retains each gateway',()=>{
  const {interfaces}=require('../firerouter/core/standalone');
  const addr=n=>[{family:'IPv4',address:'10.'+n+'.0.2',cidr:'10.'+n+'.0.2/24'}];
  const view=interfaces({wan0:addr(1),wan1:addr(2)},{wan:'wan0',gateway:'10.1.0.1',standby:{name:'wan1',gateway:'10.2.0.1'}});
  assert.equal(view.wan1.config.meta.type,'wan');
  assert.equal(view.wan1.state.gateway,'10.2.0.1');
  assert.equal(view.wan0.state.gateway,'10.1.0.1');
});

test('route journal survives restart, rejects conflicts, rolls back and tolerates link removal',t=>{
  const fs=require('node:fs');
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/standby-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const path=dir+'/state.json';
  const {controller}=require('./standby');
  const target={name:'wan1',source:'10.1.0.2',gateway:'10.2.0.1'};
  const rules=[],routes=[];
  let fail=true;
  function exec(kind,op,...args) {
    if (kind==='-j') return JSON.stringify(op==='route'?routes:rules);
    const list=kind==='route'?routes:rules;
    if (op==='add') {
      if (fail && args[1]==='30811') throw Error('route rejected');
      list.push(kind==='rule'?{priority:Number(args[1]),args}:{table:30811,gateway:args[2],dev:args[4],args});
    } else assert.deepEqual(list.pop().args,args);
  }
  const c=controller(exec,path);
  assert.throws(()=>c.route(target),/rejected/);
  assert.equal(fs.existsSync(path),false);
  c.free();
  fail=false;
  c.route(target);
  c.route(target);
  assert.equal(rules.length,2);
  assert.equal(routes.length,1);
  routes.pop();
  controller(exec,path).reset();
  c.free();
  rules.push({priority:30810});
  assert.throws(()=>c.route(target),/in use/);
  assert.equal(rules.length,1);
});

test('standby host firewall only adds DHCP replies and anti-spoofing',()=>{
  const rules=core.host(plan.network,'wan1').map(r=>r.join(' '));
  assert.equal(rules.length,2);
  assert.match(rules[0],/-i wan1 .*--sport 67 --dport 68 -j RETURN/);
  assert.equal(rules[1],'FIREWALLA_IN -s 10.10.0.0/24 -i wan1 -j DROP');
});
