'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {createHash,randomBytes} = require('node:crypto');
const {listener,rule,wanSettings,checkedSettings} = require(process.cwd()+'/standalone/lan-web');
process.env.FIREWALLA_STANDALONE='1';
const {createApp} = require(process.cwd()+'/api/app-local');

test('live LAN IP is independent of the WAN next hop and confirmation remains mandatory',()=>{
  const plan = {lan:'enp5s0',wan:'enp4s0',gateway:'10.10.0.1',network:'10.10.0.0/24'};
  const active = {lan:plan.lan,wan:plan.wan,gateway:'10.0.5.1',id:'confirmed'};
  const addresses = {enp5s0:[{family:'IPv4',address:plan.gateway}],enp4s0:[{family:'IPv4',address:'10.0.5.252'}]};
  const check = (state=active,confirmation=active.id,wan=false)=>checkedSettings(plan,state,active.id,confirmation,addresses,wan);
  assert.equal(check().gateway,'10.10.0.1');
  assert.equal(check(active,active.id,true).gateway,'10.0.5.252');
  assert.throws(()=>check(active,'different'));
  assert.throws(()=>check({...active,id:'old'}));
  assert.throws(()=>check({...active,wan:'other'}));
  addresses.enp5s0[0].address = '10.10.0.2';
  assert.throws(()=>check(),/Expected LAN address/);
});

test('WAN boot preference persists until disabled and rolls back a failed first start',t=>{
  const fs = require('node:fs');
  const {setWanWeb} = require(process.cwd()+'/standalone/policies');
  const dir = fs.mkdtempSync(require('node:os').tmpdir()+'/wan-test-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const marker = dir+'/wan-web.enabled';
  const unit = fs.readFileSync('standalone/firewalla-wan-web.service','utf8');
  assert.match(unit,/ConditionPathExists=\/etc\/firewalla\/wan-web.enabled/);
  assert.match(unit,/WantedBy=firewalla-lan-web.service/);
  assert.doesNotMatch(unit,/RuntimeMaxSec/);
  const run = (cmd,args)=>{
    assert.equal(cmd,'/usr/bin/systemctl');
    assert.equal(args.at(-1),'firewalla-wan-web.service');
    assert.equal(fs.existsSync(marker),args[0]!=='stop');
  };
  const fail = (cmd,args)=>{run(cmd,args); if (args[0]==='start') throw Error('busy');};
  assert.throws(()=>setWanWeb(true,marker,fail),/busy/);
  assert.ok(!fs.existsSync(marker));
  setWanWeb(true,marker,run);
  assert.throws(()=>setWanWeb(true,marker,fail),/busy/);
  assert.ok(fs.existsSync(marker));
  setWanWeb(false,marker,run);
  assert.ok(!fs.existsSync(marker));
});

test('LAN web rule is limited to the LAN gateway, TCP port 80 and LAN source',()=>{
  const settings={lan:'enp5s0',network:'10.10.0.0/24',gateway:'10.10.0.1'};
  assert.deepEqual(rule(settings).slice(0,10),['-i','enp5s0','-s','10.10.0.0/24','-d','10.10.0.1','-p','tcp','--dport','80']);
  assert.throws(()=>listener({...settings,gateway:'10.0.5.252'}),/Invalid LAN/);
});

test('WAN accepts any source only on the selected private WAN IP and HTTP port',()=>{
  const settings = address=>wanSettings('eth0',{eth0:[{address,family:'IPv4'}]});
  const args = rule(settings('10.0.5.252'));
  assert.deepEqual(args.slice(0,10),['-i','eth0','-s','0.0.0.0/0','-d','10.0.5.252','-p','tcp','--dport','80']);
  assert.ok(args.includes('firewalla-wan-web'));
  for (const bad of ['0.0.0.0','127.0.0.1','203.0.113.1','172.32.0.1']) assert.throws(()=>settings(bad));
  assert.throws(()=>wanSettings('eth0',{}));
});

async function start(t,isWan=false) {
  const key = randomBytes(32).toString('base64url');
  const digest = createHash('sha256').update(key).digest('hex');
  const store = {names:async()=>({}),snapshot:async()=>JSON.stringify({observedAt:Date.now(),devices:[],interfaces:[]})};
  let enabled = false;
  const deviceControl = {
    wanState:()=>({enabled,address:'10.0.5.252'}),
    wanWeb:value=>({enabled:enabled=value})
  };
  const api = createApp({digest,store,deviceControl}).listen(0,'127.0.0.1');
  await once(api,'listening');
  const web = listener({gateway:'127.0.0.1',network:isWan?'0.0.0.0/0':'127.0.0.0/24',isWan},api.address().port);
  web.listen(0,'127.0.0.1');
  await once(web,'listening');
  t.after(()=>{for (const s of [web,api]) {s.closeAllConnections();s.close();}});
  return {url:'http://127.0.0.1:'+web.address().port,key};
}

test('LAN gateway preserves local sign-in, host/origin checks and sign-out',async t=>{
  const {url,key} = await start(t);
  const headers = {origin:url,'content-type':'application/json','x-firewalla':'1'};
  const post = (path,extra)=>fetch(url+path,{method:'POST',headers:{...headers,...extra},body:JSON.stringify({key})});
  assert.equal((await fetch(url+'/')).url,url+'/dashboard/');
  assert.equal((await fetch(url+'/v1/system/status')).status,401);
  assert.equal((await post('/v1/session',{origin:'http://invalid.test'})).status,403);
  assert.equal((await post('/v1/session',{'x-firewalla':'0'})).status,403);
  const badHost = require('node:http').get(url+'/',{headers:{host:'invalid.test'}});
  const [answer] = await once(badHost,'response');
  answer.resume();
  assert.equal(answer.statusCode,403);
  const login = await post('/v1/session');
  assert.equal(login.status,204);
  assert.match(login.headers.get('set-cookie'),/^firewalla_lan_session=.*HttpOnly; SameSite=Strict/);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const status = ()=>fetch(url+'/v1/system/status',{headers:{cookie}});
  assert.equal((await status()).status,200);
  assert.equal((await post('/v1/session/logout',{cookie})).status,204);
  assert.equal((await status()).status,401);
});

test('WAN proxy requires authentication, isolates cookies and validates toggle inputs',async t=>{
  const {url,key} = await start(t,true);
  const headers = {origin:url,'content-type':'application/json','x-firewalla':'1'};
  const post = (path,body)=>fetch(url+path,{method:'POST',headers,body:JSON.stringify(body)});
  assert.equal((await post('/v1/wan-web',{enabled:true})).status,401);
  const login = await post('/v1/session',{key});
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.match(cookie,/^firewalla_wan_session=/);
  headers.cookie = cookie.replace('_wan_', '_lan_');
  assert.equal((await post('/v1/wan-web',{enabled:true})).status,401);
  headers.cookie = cookie;
  for (const body of [{enabled:'true'},{enabled:true,port:8080}])
    assert.equal((await post('/v1/wan-web',body)).status,400);
  for (const enabled of [true,false]) {
    assert.equal((await post('/v1/wan-web',{enabled})).status,200);
    assert.equal((await (await fetch(url+'/v1/wan-web',{headers})).json()).enabled,enabled);
  }
});

if (process.env.FIREWALLA_BROWSER_TEST==='1') test('Chrome signs into dashboard through the LAN HTTP listener', async t=>{
  const {url,key} = await start(t);
  const browser = await require('playwright').chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(url);
  await page.fill('#key',key);
  await page.click('#login button');
  await page.waitForSelector('#cards a');
  await page.click('#menuToggle');
  await page.click('a[href="#/network"][aria-label="Network"]');
  await page.waitForSelector('#wanWeb:not([disabled])[aria-checked=false]');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#wanWeb');
  await page.waitForSelector('#wanWeb[aria-checked=true]');
  assert.match(await page.textContent('#wanWebStatus'),/10\.0\.5\.252/);
  await page.click('#wanWeb');
  await page.waitForSelector('#wanWeb[aria-checked=false]');
  await page.click('#pageBack');
  await page.waitForSelector('#dashboardRefresh');
  await page.click('#menuToggle');
  await page.click('#logout');
  await page.waitForSelector('#key');
});

test('time requests use the LAN peer and ignore caller-supplied addresses on both listeners',async t=>{
  const api=require('node:http').createServer((req,res)=>res.end(req.headers['x-openwalla-lan']||'missing'));
  api.listen(0,'127.0.0.1');
  await once(api,'listening');
  t.after(()=>{api.closeAllConnections();api.close();});
  for (const isWan of [false,true]) {
    const web=listener({gateway:'127.0.0.1',network:isWan?'0.0.0.0/0':'127.0.0.0/24',isWan},api.address().port);
    web.listen(0,'127.0.0.1');
    await once(web,'listening');
    t.after(()=>{web.closeAllConnections();web.close();});
    const origin='http://127.0.0.1:'+web.address().port;
    const r=await fetch(origin+'/v1/time-request',{method:'POST',body:'{}',
      headers:{origin,'x-openwalla-lan':'10.0.0.9','x-firewalla':'1','content-type':'application/json'}});
    assert.equal(await r.text(),isWan?'missing':'127.0.0.1');
  }
});
