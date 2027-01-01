'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const stats=require('./rule-stats');
const custom=require('./custom-rules');
const {apply}=require('./policies');
const mac='02:00:00:00:00:01';
const rule={uid:'1',scope:'tag:1',action:'allow',type:'port',target:'',port:'443',protocol:'any',disabled:false};
const state={items:[rule]},id=stats.identity(rule);
const epoch='0123456789ab';
const row=(count,gen=epoch)=>'  '+count+'  '+count*64+' RETURN tcp -- * * 0.0.0.0/0 0.0.0.0/0 /* ow_'+id+'_'+gen+' */';
const logs=stats.samples(JSON.stringify({__REALTIME_TIMESTAMP:'19000000',
  MESSAGE:'OWR:'+id+' IN=lan0 OUT=wan0 SRC=10.0.0.2 DST=192.0.2.1 PROTO=TCP SPT=50000 DPT=443'}));
test('one tag covers all protocol and member expansions and audit fallback preserves verdicts',()=>{
  const groups={items:[{uid:'1',members:[mac,'02:00:00:00:00:02']}]};
  const input=custom.expand(state,groups,{},()=>true,true).join('\n');
  const live=stats.instrument(input,true,epoch);
  assert.equal(live.match(/-j LOG/g).length,4);
  assert.equal(live.match(/-j RETURN/g).length,4);
  assert.equal(live.split('ow_'+id+'_'+epoch).length,5);
  const v6=require('./ipv6');
  assert.deepEqual(v6.policies(live),v6.policies(input));
  const calls=[];
  apply({input},(cmd,args,{input})=>{
    calls.push(input);
    if (input.includes('-j LOG')) throw Error('unsupported');
  });
  assert.equal(calls.length,3);
  assert.equal(calls[1],calls[2]);
  assert.equal(calls[2].match(/-j RETURN/g).length,4);
});
test('delta accounting, sample timestamps, pause, replacement, reset and deletion',()=>{
  const read=(old,output,time,reset)=>stats.merge(old,state,{v4:stats.counters(output)},logs,time,reset);
  const initial=read({},row(6)+'\n'+row(4),20);
  assert.equal(initial.rows[id].hitCount,10);
  assert.equal(initial.rows[id].lastHitFlow.dp,443);
  const stable=read(initial,row(10),22);
  assert.equal(stable.rows[id].lastHitTs,20);
  const more=read(stable,row(13),23);
  assert.equal(more.rows[id].bytes,832);
  assert.equal(stats.identity({...rule,disabled:true}),id);
  const replaced=read(more,row(16,'aaaaaaaaaaaa'),24);
  assert.equal(replaced.rows[id].hitCount,29);
  const reset=read(replaced,row(17,'aaaaaaaaaaaa'),25,'1');
  const after=read(reset,row(18,'aaaaaaaaaaaa'),26);
  assert.equal(after.rows[id].hitCount,1);
  assert.equal(after.rows[id].lastHitFlow,undefined);
  assert.equal(read(after,row(21),27,'all').rows[id].hitCount,0);
  assert.deepEqual(stats.merge(after,custom.empty,{},logs,28).rows,{});
  assert.deepEqual(stats.report({items:[{...rule,port:'53'}]},JSON.stringify(after)).rows,{});
});
test('collector handles missing journal and persists one snapshot including reset baselines',()=>{
  let saved='',n=6;
  const run=(cmd,args,input)=>{
    if (cmd.endsWith('iptables')) return row(n);
    if (cmd.endsWith('journalctl')) throw Error('no journal');
    if (args.includes('GET')) return saved;
    assert.deepEqual(args,['--raw','-x','SET',stats.key]);
    saved=input;
    return 'OK';
  };
  const read=uid=>stats.collect(state,uid,run,30,'/nonexistent/').rows['1'];
  assert.equal(read().hitCount,6);
  assert.equal(read('1').hitCount,0);
  n=9;
  assert.equal(read().hitCount,3);
  assert.throws(()=>read('2'));
});

const serverBin=process.env.FIREWALLA_TEST_REDIS;
const cli=serverBin?.replace(/redis-server$/,'redis-cli');
const fs=require('node:fs');
test('Redis restart restores statistics without replaying sampled counters',{skip:!cli||!fs.existsSync(cli),timeout:12000},async t=>{
  const {spawn,execFileSync}=require('node:child_process');
  const {once}=require('node:events');
  const dir=fs.mkdtempSync('/tmp/fw-stats-'),socket=dir+'/redis.sock';
  let server;
  async function start() {
    server=spawn(serverBin,['--dir',dir,'--port','0','--unixsocket',socket,'--save','']);
    for (let i=0;!fs.existsSync(socket);i++) {
      if (i>100) throw Error('Redis startup failed');
      await new Promise(resolve=>setTimeout(resolve,20));
    }
  }
  const redis=(args,input)=>execFileSync(cli,['-s',socket,...args],{input,encoding:'utf8',timeout:2000});
  const run=(cmd,args,input)=>cmd.endsWith('redis-cli')?redis(args,input):cmd.endsWith('iptables')?row(41):'';
  t.after(async()=>{
    if (server?.exitCode===null) {const done=once(server,'exit');server.kill();await done;}
    fs.rmSync(dir,{recursive:true,force:true});
  });
  await start();
  const get=()=>stats.collect(state,undefined,run,30,dir+'/').rows['1'].hitCount;
  assert.equal(get(),41);
  const done=once(server,'exit');
  redis(['SHUTDOWN','SAVE']);
  await done;
  await start();
  assert.equal(stats.report(state,redis(['--raw','GET',stats.key])).rows['1'].hitCount,41);
  assert.equal(get(),41);
  stats.collect(state,'all',run,31,dir+'/');
  assert.equal(get(),0);
});
