'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {join} = require('node:path');
const {apply,compile,domains} = require(process.cwd()+'/standalone/adblock');
const {selectLists,enabledLists,systemEnabled,RELOAD_INTERVAL} = require(process.cwd()+'/sensor/adblockCore');
const normal = '# Number of entries: 10000\n'+Array.from({length:10000},(_,i)=>'ads'+i+'.example').join('\n');

function setup(t) {
  const dir = fs.mkdtempSync(join(require('node:os').tmpdir(),'ads-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const write = (key,data)=>fs.writeFileSync(join(dir,key),data);
  const read = key=>fs.readFileSync(join(dir,key),'utf8');
  write('block.txt','ads.example');
  write('allow.txt','');
  write('servers','# off\n');
  const io = {download:()=>normal,attached:()=>true,reload:()=>{},check:()=>{}};
  return {dir,io,read,write,run:command=>apply(command,dir,io)};
}

test('original ad block defaults, overrides, update interval and system switch',()=>{
  const catalog={normal:{default:true},extra:{default:false}};
  assert.deepEqual(enabledLists(selectLists(catalog)),['normal']);
  assert.deepEqual(enabledLists(selectLists(catalog,{unknown:'on',extra:'on'})),['extra']);
  assert.equal(systemEnabled('true'),false);
  assert.equal(RELOAD_INTERVAL,86400000);
  assert.equal(require('node:fs').readFileSync('standalone/firewalla-adblock.timer','utf8').includes('OnCalendar=daily'),true);
});

test('allow rules cover subtrees and override blocked parents and descendants',()=>{
  assert.equal(compile('local','','Ads.Example.\nads.example\na.good.ads.example\n# ignored\nb.other.test',
    'good.ads.example\nother.test'),'# local\nserver=/ads.example/\nserver=/good.ads.example/#\n');
  assert.equal(compile('local','','ads.test','ads.test'),'# local\n');
});

test('reject injected directives, IP addresses, unsupported or incomplete lists',()=>{
  for (const bad of ['.', 'com','a..b','*.example','1.2.3.4','-f.test','host.local','a.fire.walla','ads.test/#',
    'ads.example\nserver=/test/','a'.repeat(64)+'.net','bad\0.test']) assert.throws(()=>domains(bad));
  assert.throws(()=>domains(normal.split('\n').slice(0,-1).join('\n'),true));
  assert.throws(()=>domains('ads.example',true));
});

test('local-only mode, cache and disabled mode need no network',async t=>{
  const {io,read,run,write}=setup(t);
  io.attached=()=>false;
  io.reload=()=>assert.fail();
  assert.deepEqual(await run('enable'),{mode:'normal',blocked:10001,live:false});
  io.download=()=>assert.fail();
  write('allow.txt','ads.example');
  assert.equal((await run('apply')).blocked,10000);
  assert.equal((await run('local')).blocked,0);
  await run('update');
  write('block.txt','invalid');
  await run('disable');
  await run('update');
  assert.equal(read('servers'),'# off\n');
});

test('bad downloads, syntax and live health failures keep the previous filter',async t=>{
  const {io,run,read}=setup(t);
  await run('local');
  const initial=read('servers');
  io.download=()=>'<html>unavailable</html>';
  await assert.rejects(run('enable'),/Invalid domain/);
  assert.equal(read('servers'),initial);
  io.download=()=>normal;
  io.check=()=>{throw Error('bad syntax');};
  await assert.rejects(run('enable'),/bad syntax/);
  assert.equal(read('servers'),initial);
  io.check=()=>{};
  const seen=[];
  io.reload=body=>{seen.push(body); if (body!==initial) throw Error('bad DNS');};
  await assert.rejects(run('enable'),/bad DNS/);
  assert.equal(seen.length,2);
  assert.equal(seen[1],initial);
  assert.equal(read('servers'),initial);
});

test('ad block worker accepts fixed commands and edits only validated domain lines',async t=>{
  const {command} = require(process.cwd()+'/standalone/adblock-ui');
  const {editList} = require(process.cwd()+'/standalone/adblock');
  const {dir,write,read} = setup(t);
  assert.deepEqual(command({action:'add',list:'allow',domain:'Ads.TEST.'}),['add','allow','ads.test']);
  for (const bad of [{action:'up'},{action:'add',list:'../other',domain:'a.test'},
    {action:'device',value:'on',mac:'foo'},{action:'remove',list:'block',domain:'a.test\nb.test'}])
    assert.throws(()=>command(bad));
  const before='# Local rules\nADS.Example.\nother.test\n';
  write('block.txt',before);
  await assert.rejects(editList('remove','block','ads.example',dir,async()=>{throw Error('reload failed');}));
  assert.equal(read('block.txt'),before);
  await editList('remove','block','ads.example',dir,async()=>{});
  assert.equal(read('block.txt'),'# Local rules\nother.test\n');
});

test('negative DNS evidence matches the active LAN, effective device policy and closest rule only once',t=>{
  const {index,open} = require(process.cwd()+'/standalone/adblock-stats');
  const {hitCount} = require(process.cwd()+'/sensor/adblockCore');
  const {dir}=setup(t);
  const file=join(dir,'test.sqlite');
  const mac='02:00:00:00:00:01';
  const plan={lan:'lan0',network:'10.10.0.0/24',gateway:'10.10.0.1'};
  const policy={protect:true,default:true,devices:{}};
  const rules=index(compile('local','','ads.test','safe.ads.test'));
  const event={ts:100,mac,src:'10.10.0.4',dst:plan.gateway,domain:'x.ads.test',id:'one'};
  const batch={checkedAt:101000,interface:'lan0',negatives:[event,
    {...event,id:'two',domain:'a.safe.ads.test'},{...event,id:'three',domain:'unknown.test'},
    {...event,id:'four',src:'192.0.2.1'},{...event,id:'five',dst:'10.10.0.9'}]};
  assert.equal(hitCount({reason:'adblock',ac:'allow',ts:100}),0);
  let db=open(file);
  const collect=(p=policy,since=0)=>db.collect(batch,plan,p,rules,since,101);
  collect({...policy,devices:{[mac]:-1}});
  collect({...policy,default:false});
  collect(policy,101);
  assert.equal(db.summary(101).day,0);
  collect();
  db.close();
  db=open(file);
  t.after(()=>db.close());
  collect();
  assert.deepEqual(db.summary(101).top.map(r=>({...r})),[{domain:'x.ads.test',n:1}]);
  assert.equal(db.summary(86501).day,0);
  assert.equal(db.summary(86501).week,1);
  db.clear(101);
  collect();
  assert.equal(db.summary(101).week,0);
});

const feeds=require(process.cwd()+'/standalone/subscriptions');
const source='https://feed.example/domains.txt';
test('subscription URLs require direct public HTTPS and a public IPv4 destination',()=>{
  const {command}=require(process.cwd()+'/standalone/adblock-ui');
  const add=url=>command({action:'subscribe',name:'Example',url});
  assert.equal(add(source+'@latest')[2],source+'@latest');
  assert.deepEqual(add(source),['subscribe','Example',source]);
  for (const url of ['http://feed.example','file:///etc/passwd','https://localhost','https://[::1]',
    'https://127.1/','https://user@feed.example','https://feed.example:8443',source+'?token=x',source+'\n'])
    assert.throws(()=>add(url));
  for (const ip of ['127.0.0.1','10.0.0.1','169.254.169.254','100.64.0.1','192.168.1.1','::1','224.0.0.1'])
    assert.equal(feeds.publicAddress(ip,{}),false);
  assert.equal(feeds.publicAddress('1.1.1.1',{wan:[{address:'1.1.1.1'}]}),false);
  assert.equal(feeds.publicAddress('1.1.1.1',{}),true);
  assert.throws(()=>command({action:'unsubscribe',id:'../block.txt'}));
});

test('subscriptions normalize hosts and wildcards and reject unsafe, empty and truncated lists',()=>{
  assert.deepEqual(feeds.normalize('# note\n0.0.0.0 Ads.Example # host\n*.ads.example\n127.0.0.1 localhost\n:: other.test',domains),
    {text:'ads.example\nother.test',count:2});
  for (const text of ['# empty','<html>','server=/x.test/','||ads.test^','@@||foo.test^','1.2.3.4 example.test',
    'good.test\naddress=/bad.test/',' # ignored\n','company.local','# Number of entries: 2\nads.example'])
    assert.throws(()=>feeds.normalize(text,domains));
});

test('subscription lifecycle keeps local mode offline and merges allow rules with live updates',async t=>{
  const {dir,io,run,read,write}=setup(t);
  io.fetch=async()=> 'ads.example\nspy.test\nblocked.test';
  await run('local');
  await run(['subscribe','Example',source]);
  const [item]=feeds.read(dir);
  assert.equal(feeds.summary([item])[0].text,undefined);
  assert.equal(fs.statSync(join(dir,'subscriptions.json')).mode&0o777,0o600);
  await assert.rejects(run(['subscribe','Second',source]));
  assert.doesNotMatch(read('servers'),/spy/);
  let calls=0;
  io.fetch=async()=>{ calls++;return item.text; };
  await run('update');
  assert.equal(calls,0);
  write('allow.txt','spy.test\ngood.blocked.test');
  await run('subscriptions');
  assert.equal(calls,1);
  assert.equal(read('servers'),'# subscriptions\nserver=/ads.example/\nserver=/blocked.test/\nserver=/good.blocked.test/#\n');
  await run(['pause',item.id]);
  await run('update');
  assert.equal(calls,1);
  assert.doesNotMatch(read('servers'),/blocked/);
  await run(['resume',item.id]);
  await run('enable');
  assert.equal(calls,3);
  assert.match(read('servers'),/ads9999.example/);
  assert.match(read('servers'),/blocked.test/);
  await run(['unsubscribe',item.id]);
  assert.deepEqual(feeds.read(dir),[]);
  assert.doesNotMatch(read('servers'),/blocked.test/);
  await run('disable');
});

test('daily refresh retains failed sources, applies healthy ones, rolls back rejected DNS changes',async t=>{
  const {dir,io,run,read}=setup(t);
  await run('subscriptions');
  io.fetch=async()=>'<html>';
  await assert.rejects(run(['subscribe','Example',source]));
  assert.deepEqual(feeds.read(dir),[]);
  io.fetch=async url=>url===source?'keep.test':'before.test';
  await run(['subscribe','Example',source]);
  await run(['subscribe','Other',source+'2']);
  io.fetch=async url=>url===source?'':'after.test';
  await run('update');
  const [failed,ok]=feeds.read(dir);
  assert.ok(failed.failed && !ok.failed);
  assert.match(read('servers'),/keep.test/);
  assert.match(read('servers'),/after.test/);
  assert.doesNotMatch(read('servers'),/before.test/);
  const old=read('servers'), cache=read('subscriptions.json');
  io.fetch=async()=>'changed.test';
  io.reload=text=>{if (text!==old) throw Error('bad DNS');};
  await assert.rejects(run(['refresh',ok.id]),/bad DNS/);
  assert.equal(read('servers'),old);
  assert.equal(read('subscriptions.json'),cache);
});

test('a Normal outage does not prevent valid subscription refreshes',async t=>{
  const {dir,io,run,read}=setup(t);
  await run('enable');
  io.fetch=async()=>'one.example';
  await run(['subscribe','Example',source]);
  io.download=()=>{throw Error('unavailable');};
  io.fetch=async()=>'two.example';
  await assert.rejects(run('update'),/Normal update failed/);
  assert.match(read('servers'),/two.example/);
  assert.match(read('servers'),/ads9999.example/);
  assert.equal(feeds.read(dir)[0].text,'two.example');
});

test('unreachable default list defers only the download and respects later disable',async t=>{
  const {io,run,read,dir}=setup(t);
  const pending=join(dir,'normal.pending');
  io.download=()=>{throw Error('offline');};
  assert.equal((await run('bootstrap')).mode,'off');
  assert.ok(fs.existsSync(pending));
  assert.equal(read('servers'),'# off\n');
  io.download=()=>normal;
  assert.equal((await run('update')).mode,'normal');
  assert.ok(!fs.existsSync(pending));
  io.download=()=>{throw Error('offline');};
  assert.equal((await run('bootstrap')).mode,'normal');
  await run('disable');
  await run('bootstrap');
  await run('disable');
  assert.ok(!fs.existsSync(pending));
  assert.equal(await run('update'),undefined);
  io.download=()=>normal;
  io.check=()=>{throw Error('dnsmasq rejected');};
  await assert.rejects(run('bootstrap'),/dnsmasq rejected/);
});
