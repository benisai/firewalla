'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs');
const geo=require('./geo-inbound'),custom=require('./custom-rules'),stats=require('./rule-stats');
const {validMac,apply,update}=require('./policies');
const mac='02:00:00:00:00:01',mac2='02:00:00:00:00:02';
const groups={items:[{uid:'1',members:[mac,mac2]}]};
const rule={uid:'1',type:'country',scope:'firewall',action:'block',target:'US',disabled:false,protocol:'any',port:''};
const binding={lan:'fwv12',ip:'10.0.12.8',mac};
function setup(t) {
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/geo-test-')+'/';
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.copyFileSync('firerouter/network/ubuntu.example.json',dir+'network.json');
  fs.writeFileSync(dir+'hardening.json',JSON.stringify({connection:'192.0.2.10 51000 192.0.2.1 22'}));
  fs.writeFileSync(dir+'standby.json',JSON.stringify({name:'backup0'}));
  fs.writeFileSync(dir+'addressing.json',JSON.stringify({reservations:[binding]}));
  return dir;
}
test('legacy direction and counter ID survive independent geographic list edits',()=>{
  const edit={revision:1,scope:'firewall',geography:'country',targets:['DE'],direction:'inbound'};
  const state=custom.change({revision:1,items:[rule]},edit,groups,null,validMac);
  assert.equal(state.items.length,2);
  assert.deepEqual(state.items[0],rule);
  assert.equal(stats.identity({...rule,direction:'outbound'}),stats.identity(rule));
  assert.notEqual(stats.identity({...rule,direction:'bidirection'}),stats.identity(rule));
  assert.equal(custom.expand(state,groups,{},validMac).length,1);
  const cleared=custom.change(state,{...edit,revision:2,targets:[]},groups,null,validMac);
  assert.deepEqual(cleared.items,[rule]);
  assert.throws(()=>custom.change(state,{...edit,revision:2,direction:'any'},groups,null,validMac));
  assert.throws(()=>custom.expand({items:[{...rule,scope:mac,type:'ip',target:'8.8.8.8',direction:'inbound'}]},groups,{},validMac));
});
test('new WAN traffic uses source sets after DNAT, with local management exceptions and reserved group targets',t=>{
  const dir=setup(t);
  const state={items:[{...rule,direction:'bidirection'},{...rule,uid:'2',direction:'inbound',scope:'tag:1'}]};
  const ctx=geo.context(state,groups,dir,validMac);
  assert.deepEqual(ctx.pending,{'2':1});
  const rows=geo.render(state,groups,ctx,dir,validMac);
  const text=geo.transaction(rows,[]);
  for (const base of ['INPUT','FORWARD']) assert.ok(text.includes('-I '+base+' -m conntrack --ctstate NEW --ctdir ORIGINAL -j FW_GEO_IN'));
  assert.match(text,/--dst-type LOCAL -s 192.0.2.10 -p tcp --dport 22 -j RETURN/);
  assert.doesNotMatch(text,/ACCEPT|ESTABLISHED|-i fwv/);
  assert.equal(rows.filter(l=>l.endsWith('DROP')).length,4);
  assert.equal(rows.filter(l=>l.includes('-o fwv12')&&l.includes('-d 10.0.12.8')).length,2);
  assert.equal(rows.filter(l=>l.includes('-i backup0')).length,2);
  assert.equal((stats.instrument(text,true).match(/ -j LOG /g)||[]).length,4);
  assert.match(rows.at(-1),/country_US src -m comment/);
  assert.match(custom.expand(state,groups,{},validMac)[0],/country_US dst -j DROP/);
  const inboundOnly={items:[state.items[1]]};
  assert.deepEqual(geo.render(inboundOnly,groups,{...ctx,bindings:[]},dir,validMac),[]);
  assert.deepEqual(require('./ipv6').restricted({custom:inboundOnly,groups}),[]);
  assert.deepEqual(custom.expand(inboundOnly,groups,{},validMac),[]);
  assert.throws(()=>geo.render(state,groups,{...ctx,wans:['eth0\nCOMMIT']},dir,validMac));
  assert.match(geo.transaction([],rows),/-D FORWARD .*\n-F FW_GEO_IN\n-X FW_GEO_IN/);
});
test('policy update rebinds reservations on tick, removes hooks on pause and preserves prior state on failure',t=>{
  const config=setup(t),runtime=config+'live/';
  fs.mkdirSync(runtime);
  let plan;
  const opts={config,runtime,geography:{prepare(){},prune(){}},shape(){},isolate(){},install:p=>{plan=p;}};
  update('init',null,opts);
  const edit={revision:0,scope:mac,geography:'country',targets:['DE'],direction:'inbound'};
  const first=update('device',{rule:edit},opts);
  assert.ok(first.geoIncoming);
  assert.equal(plan.priorIngress.length,0);
  assert.ok(!plan.input.includes('country_DE'));
  fs.writeFileSync(config+'addressing.json','{"reservations":[]}');
  assert.throws(()=>update('tick',null,{...opts,install(){throw Error('blocked');}}),/blocked/);
  assert.equal(JSON.parse(fs.readFileSync(runtime+'policies.json')).geoIncoming,true);
  const pending=update('tick',null,opts);
  assert.equal(pending.geoIncoming,false);
  assert.ok(plan.priorIngress.length);
  assert.deepEqual(pending.geoContext.pending,{'1':1});
  fs.writeFileSync(config+'addressing.json',JSON.stringify({reservations:[binding]}));
  assert.ok(update('tick',null,opts).geoIncoming);
  assert.equal(update('device',{rule:{revision:1,uids:['1'],operation:'disable'}},opts).geoIncoming,false);
});
test('filter commit failure removes newly installed inbound hooks and counters merge both directions',()=>{
  const bidir={...rule,direction:'bidirection'},id=stats.identity(bidir),calls=[];
  assert.throws(()=>apply({input:'*filter\nCOMMIT\n',ingress:['-A FW_GEO_IN -i eth0 -j DROP']},(cmd,args,{input})=>{
    if (!args.includes('--test')) {
      calls.push(input);
      if (input.startsWith('*filter')) throw Error('commit failed');
    }
  }),/commit failed/);
  assert.match(calls.at(-1),/-X FW_GEO_IN/);
  const set=n=>stats.counters(n+' '+n*32+' DROP all -- * * 0/0 0/0 /* ow_'+id+'_0123456789ab */');
  const state={items:[bidir]},sets={v4:set(3),inbound:set(5)};
  const first=stats.merge({},state,sets,new Map(),123);
  assert.equal(stats.merge(first,state,sets,new Map(),125).rows[id].hitCount,8);
});
