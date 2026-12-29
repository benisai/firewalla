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
  return {io,read,write,run:command=>apply(command,dir,io)};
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
