'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {createHash,randomBytes} = require('node:crypto');
const {listener,rule} = require(process.cwd()+'/standalone/lan-web');
process.env.FIREWALLA_STANDALONE='1';
const {createApp} = require(process.cwd()+'/api/app-local');

test('LAN web rule is limited to the LAN gateway, TCP port 80 and LAN source',()=>{
  const settings={lan:'enp5s0',network:'10.10.0.0/24',gateway:'10.10.0.1'};
  assert.deepEqual(rule(settings).slice(0,10),['-i','enp5s0','-s','10.10.0.0/24','-d','10.10.0.1','-p','tcp','--dport','80']);
  assert.throws(()=>listener({...settings,gateway:'10.0.5.252'}),/Invalid LAN/);
});

async function start(t) {
  const key = randomBytes(32).toString('base64url');
  const digest = createHash('sha256').update(key).digest('hex');
  const store = {names:async()=>({}),snapshot:async()=>JSON.stringify({observedAt:Date.now(),devices:[],interfaces:[]})};
  const api = createApp({digest,store}).listen(0,'127.0.0.1');
  await once(api,'listening');
  const web = listener({gateway:'127.0.0.1',network:'127.0.0.0/24'},api.address().port);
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
  await page.click('#logout');
  await page.waitForSelector('#key');
});
